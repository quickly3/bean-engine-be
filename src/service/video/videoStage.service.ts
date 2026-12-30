import { Injectable } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import moment from 'moment';
import { VideoPipelineService } from './videoPipeline.service';
import { VideoScriptService } from './videoScript.service';
import { VideoAudioService } from './videoAudio.service';
import { VideoFrameService } from './videoFrame.service';
import { VideoSceneHtmlService } from './videoSceneHtml.service';
import { VideoComposeService } from './videoCompose.service';
import { VideoBilibiliService } from './videoBilibili.service';
import { HackNewsVideoSelectionService } from 'src/service/hacknews/hackNewsVideoSelection.service';
import { probeDuration } from './utils/ffmpeg.util';
import {
  BILIBILI_FILE_NAME,
  SceneAudio,
  SceneFrame,
  SUBTITLE_FILE_NAME,
  SUBTITLE_TEXT_FILE_NAME,
  VideoScript,
  VideoSource,
} from './video.types';

/**
 * 分阶段调试执行服务。
 * 每个方法对应 `video:daily -c <command>` 的一个子命令，
 * 负责准备工作日目录、读取/生成剧本、调用对应阶段服务并打印结果。
 */
@Injectable()
export class VideoStageService {
  constructor(
    private readonly videoPipelineService: VideoPipelineService,
    private readonly scriptService: VideoScriptService,
    private readonly audioService: VideoAudioService,
    private readonly frameService: VideoFrameService,
    private readonly sceneHtmlService: VideoSceneHtmlService,
    private readonly composeService: VideoComposeService,
    private readonly bilibiliService: VideoBilibiliService,
    private readonly videoSelectionService: HackNewsVideoSelectionService,
  ) {}

  /** P0 维度打分：为候选新闻补齐缺失的 dimensions（已有完整维度直接跳过） */
  async generateDimensions(date?: string): Promise<void> {
    const day = date || moment().format('YYYY-MM-DD');
    const reportDate =
      this.videoSelectionService.getReportDateForVideoDate(day);
    const result =
      await this.videoSelectionService.analyzeCandidates(reportDate);

    console.log(`\n视频日期: ${day}`);
    console.log(`候选日期(reportDate): ${reportDate}`);
    console.log(`候选新闻: ${result.total} 条`);
    console.log(`已有 dimensions 跳过: ${result.skipped} 条`);
    console.log(`本次生成 dimensions: ${result.analyzedNow} 条`);
    console.log(`失败（下次运行会重试）: ${result.failed} 条`);
  }

  /** 全流程（默认开启 thinking 模式）；from 可指定从某个阶段开始 */
  async runAll(date?: string, thinking = true, from?: string): Promise<void> {
    const meta = await this.videoPipelineService.run({ date, thinking, from });

    console.log(`\n视频日期: ${meta.date}`);
    console.log(`新闻数量: ${meta.sourceCount}`);
    console.log(`场景数量: ${meta.sceneCount}`);
    console.log(`视频时长: ${meta.duration.toFixed(1)}s`);
    console.log(`视频文件: ${meta.videoPath}`);
    console.log(`生成耗时: ${(meta.elapsedMs / 1000).toFixed(1)}s`);
    if (meta.bilibiliPath) {
      console.log(`B站简介: ${meta.bilibiliPath}`);
    }
    if (meta.bilibiliCoverPath) {
      console.log(`B站封面: ${meta.bilibiliCoverPath}`);
    }
    const usage = meta.tokenUsage;
    console.log(
      usage
        ? `Token 消耗: 共 ${usage.calls} 次 LLM 调用，输入 ${
            usage.promptTokens
          } + 输出 ${usage.completionTokens} = 总计 ${usage.totalTokens} tokens`
        : 'Token 消耗: 0（未使用 AI 接口）',
    );
  }

  /** P1 取数：写入 raw.json */
  async fetchSource(date?: string): Promise<void> {
    const { day, workdir } = this.prepareWorkdir(date);
    const source = await this.scriptService.fetchSource();
    const rawPath = path.join(workdir, 'raw.json');
    fs.writeFileSync(
      rawPath,
      JSON.stringify({ date: day, ...source }, null, 2),
      'utf-8',
    );

    console.log(`\n视频日期: ${day}`);
    console.log(`新闻数量: ${source.total}`);
    console.log(`文件路径: ${rawPath}`);
  }

  /** P2 剧本改写：生成 script.json */
  async buildScript(date?: string): Promise<void> {
    const { day, workdir } = this.prepareWorkdir(date);
    const source = await this.scriptService.fetchSource();
    const script = await this.scriptService.buildScript(source, day, workdir);

    console.log(`\n视频日期: ${script.date}`);
    console.log(`场景数量: ${script.scenes.length}`);
    console.log(`文件路径: ${this.scriptPath(workdir)}`);
    this.printScenes(script);
  }

  /** P3 字幕切分调试：只调用 AI 切分并校验，不合成音频 */
  async debugSegmentation(date?: string, sceneId?: string): Promise<void> {
    const { day, workdir } = this.prepareWorkdir(date);
    const script = this.readScript(workdir);
    const scenes = sceneId
      ? script.scenes.filter((scene) => scene.id === sceneId)
      : script.scenes;
    if (!scenes.length) {
      throw new Error(`未在 ${day} 的剧本中找到场景 ${sceneId}`);
    }

    const reports = await this.audioService.debugSubtitleSegmentation(scenes);

    console.log(`\n========== 字幕切分结果（${day}） ==========`);
    for (const report of reports) {
      console.log(
        `\n[场景 ${report.sceneId}] AI 校验：${
          report.usedAi ? '通过' : '未通过（回退规则切分）'
        }`,
      );
      console.log(
        `  原文（${[...report.narration].length} 字）：${report.narration}`,
      );
      console.log(
        `  AI 切片（${report.aiSegments.length} 条）：${
          report.aiSegments.length ? report.aiSegments.join(' | ') : '（空）'
        }`,
      );
      console.log(
        `  最终采用（${report.segments.length} 条）：${report.segments.join(
          ' | ',
        )}`,
      );
    }

    const passed = reports.filter((report) => report.usedAi).length;
    console.log(
      `\n切分校验通过：${passed}/${reports.length} 个场景（${
        reports.length - passed
      } 个回退规则切分）`,
    );
  }

  /** P3 配音与字幕：生成 audio/*.mp3 与 audio/*.srt */
  async synthesize(date?: string, sceneId?: string): Promise<void> {
    const { day, workdir } = this.prepareWorkdir(date);
    const script = this.pickScenes(
      await this.loadOrBuildScript(day, workdir),
      sceneId,
    );
    const audios = await this.audioService.synthesize(script, workdir);

    console.log(`\n配音完成：${audios.length} 个场景`);
    for (const audio of audios) {
      console.log(
        `  ${audio.sceneId}  ${audio.duration.toFixed(2)}s  ${
          audio.cues.length
        } 条字幕`,
      );
    }
    console.log(`\n字幕文件: ${path.join(workdir, SUBTITLE_FILE_NAME)}`);
    console.log(`文本副本: ${path.join(workdir, SUBTITLE_TEXT_FILE_NAME)}`);
  }

  /** P4 页面画面：AI 依据每条新闻摘要生成各场景页面 HTML（frames 渲染时自动复用） */
  async generateSceneHtml(date?: string): Promise<void> {
    const { day, workdir } = this.prepareWorkdir(date);
    const script = await this.loadOrBuildScript(day, workdir);
    const source = await this.loadSource(day, workdir);
    const result = await this.sceneHtmlService.generateSceneBodies(
      script,
      source,
      workdir,
    );

    console.log(`\n场景页面完成（${day}）`);
    console.log(`  新生成: ${result.generated.join('、') || '无'}`);
    console.log(`  缓存复用: ${result.reused.join('、') || '无'}`);
    console.log(`  回退模板: ${result.fallback.join('、') || '无'}`);
    console.log(`目录: ${path.join(workdir, 'scene-html')}`);
  }

  /** P4 画面截图 */
  async renderFrames(date?: string, sceneId?: string): Promise<void> {
    const { day, workdir } = this.prepareWorkdir(date);
    const script = this.pickScenes(
      await this.loadOrBuildScript(day, workdir),
      sceneId,
    );
    const frames = await this.frameService.renderScenes(script, workdir);

    console.log(`\n画面截图完成：${frames.length} 张`);
    console.log(`目录: ${path.join(workdir, 'frames')}`);
  }

  /** P4 封面 */
  async renderCover(date?: string): Promise<void> {
    const { day, workdir } = this.prepareWorkdir(date);
    const script = await this.loadOrBuildScript(day, workdir);
    const coverPath = await this.frameService.renderCover(script, workdir);

    console.log(`\n封面完成: ${coverPath}`);
  }

  /** P5/P6 合成与质检：复用已生成的截图、配音与字幕 */
  async compose(date?: string): Promise<void> {
    const { day, workdir } = this.prepareWorkdir(date);
    const script = this.readScript(workdir);

    const frames: SceneFrame[] = script.scenes.map((scene) => {
      const framePath = path.join(workdir, 'frames', `${scene.id}.png`);
      if (!fs.existsSync(framePath)) {
        throw new Error(`缺少截图 ${framePath}，请先执行 -c frames`);
      }
      return { sceneId: scene.id, framePath };
    });

    const audios: SceneAudio[] = [];
    for (const scene of script.scenes) {
      const audioPath = path.join(workdir, 'audio', `${scene.id}.mp3`);
      const subtitlePath = `audio/${scene.id}.srt`;
      if (!fs.existsSync(audioPath)) {
        throw new Error(`缺少配音 ${audioPath}，请先执行 -c audio`);
      }
      if (!fs.existsSync(path.join(workdir, subtitlePath))) {
        throw new Error(`缺少字幕 ${subtitlePath}，请先执行 -c audio`);
      }
      audios.push({
        sceneId: scene.id,
        audioPath,
        subtitlePath,
        duration: await probeDuration(audioPath),
        cues: [],
      });
    }

    const { videoPath, duration } = await this.composeService.compose(
      script,
      frames,
      audios,
      workdir,
    );

    console.log(`\n视频日期: ${day}`);
    console.log(`视频时长: ${duration.toFixed(1)}s`);
    console.log(`视频文件: ${videoPath}`);
  }

  /** P7 B站简介：依据剧本与新闻摘要生成 bilibili.json（标题、简介、分区、标签） */
  async generateBilibiliDesc(date?: string): Promise<void> {
    const { day, workdir } = this.prepareWorkdir(date);
    const script = this.readScript(workdir);
    const source = await this.loadSource(day, workdir);
    const info = await this.bilibiliService.generateDesc(
      script,
      source,
      workdir,
    );

    console.log(`\nB站简介完成（${day}）`);
    console.log(`  标题: ${info.title}`);
    console.log(`  分区: ${info.分区} / ${info.二级分区}`);
    console.log(`  标签: ${info.标签.join('、')}`);
    console.log(`文件路径: ${path.join(workdir, BILIBILI_FILE_NAME)}`);
  }

  /** P8 B站封面：LLM 生成封面文案并渲染 bilibili-cover.png（1920×1080） */
  async renderBilibiliCover(date?: string): Promise<void> {
    const { day, workdir } = this.prepareWorkdir(date);
    const script = this.readScript(workdir);
    const coverPath = await this.bilibiliService.generateCover(
      script,
      workdir,
    );

    console.log(`\nB站封面完成: ${coverPath}`);
  }

  private prepareWorkdir(date?: string): { day: string; workdir: string } {
    const day = date || moment().format('YYYY-MM-DD');
    const workdir = path.join(process.cwd(), 'output', 'videos', day);
    fs.mkdirSync(workdir, { recursive: true });
    return { day, workdir };
  }

  private scriptPath(workdir: string): string {
    return path.join(workdir, 'script.json');
  }

  /** 读取已生成的剧本，缺失时提示先执行 script 子命令 */
  private readScript(workdir: string): VideoScript {
    const scriptPath = this.scriptPath(workdir);
    if (!fs.existsSync(scriptPath)) {
      throw new Error(`未找到 ${scriptPath}，请先执行 -c script`);
    }
    return JSON.parse(fs.readFileSync(scriptPath, 'utf-8')) as VideoScript;
  }

  /** 优先复用 script.json，缺失时重新取数并生成剧本 */
  private async loadOrBuildScript(
    day: string,
    workdir: string,
  ): Promise<VideoScript> {
    if (fs.existsSync(this.scriptPath(workdir))) {
      console.log(`复用已有剧本: ${this.scriptPath(workdir)}`);
      return this.readScript(workdir);
    }
    const source = await this.scriptService.fetchSource();
    return this.scriptService.buildScript(source, day, workdir);
  }

  /** 优先复用 raw.json（取数产物），缺失时重新取数 */
  private async loadSource(day: string, workdir: string): Promise<VideoSource> {
    const rawPath = path.join(workdir, 'raw.json');
    if (fs.existsSync(rawPath)) {
      const raw = JSON.parse(fs.readFileSync(rawPath, 'utf-8')) as VideoSource;
      if (raw.items?.length) {
        return {
          total: raw.items.length,
          items: raw.items,
          top: raw.top || [],
        };
      }
    }
    return this.scriptService.fetchSource();
  }

  /** 调试单场景：仅保留指定场景，未指定时返回原剧本 */
  private pickScenes(script: VideoScript, sceneId?: string): VideoScript {
    if (!sceneId) {
      return script;
    }
    const scenes = script.scenes.filter((scene) => scene.id === sceneId);
    if (!scenes.length) {
      throw new Error(`未在 ${script.date} 的剧本中找到场景 ${sceneId}`);
    }
    return { ...script, scenes };
  }

  private printScenes(script: VideoScript): void {
    console.log('\n场景列表:');
    for (const scene of script.scenes) {
      console.log(
        `  ${scene.id} [${scene.type}] ${scene.heading}（${
          [...scene.narration].length
        } 字）`,
      );
    }
  }
}
