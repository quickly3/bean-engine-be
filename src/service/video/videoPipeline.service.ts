import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs';
import * as path from 'path';
import moment from 'moment';
import { VideoScriptService } from './videoScript.service';
import { VideoAudioService } from './videoAudio.service';
import { VideoFrameService } from './videoFrame.service';
import { VideoSceneHtmlService } from './videoSceneHtml.service';
import { VideoComposeService } from './videoCompose.service';
import {
  SceneAudio,
  SceneFrame,
  TokenUsageSummary,
  VideoMeta,
  VideoScript,
  VideoSource,
} from './video.types';
import { DeepSeekService } from 'src/service/ai/deepseek.service';
import { probeDuration } from './utils/ffmpeg.util';

export interface RunVideoPipelineOptions {
  date?: string;
  /** 本流程所有 LLM 调用使用的模型，默认 flash */
  modelType?: 'flash' | 'pro';
  /** 是否开启 LLM thinking 模式，默认关闭 */
  thinking?: boolean;
  /** 从指定阶段开始执行：fetch/script/audio/frames/cover/compose 或 1~6 */
  from?: string;
}

const PIPELINE_STAGE_NAMES = ['取数', '剧本改写', '页面画面', '配音', '画面截图', '封面', '合成质检'];
const PIPELINE_STAGE_KEYS = ['fetch', 'script', 'art', 'audio', 'frames', 'cover', 'compose'];
const PIPELINE_STAGE_ALIASES: Record<string, number> = {
  '1': 0,
  fetch: 0,
  取数: 0,
  '2': 1,
  script: 1,
  剧本: 1,
  剧本改写: 1,
  '3': 2,
  art: 2,
  页面画面: 2,
  '4': 3,
  audio: 3,
  配音: 3,
  '5': 4,
  frames: 4,
  画面: 4,
  画面截图: 4,
  '6': 5,
  cover: 5,
  封面: 5,
  '7': 6,
  compose: 6,
  合成: 6,
  合成质检: 6,
};

@Injectable()
export class VideoPipelineService {
  private readonly logger = new Logger(VideoPipelineService.name);

  constructor(
    private readonly configService: ConfigService,
    private readonly scriptService: VideoScriptService,
    private readonly audioService: VideoAudioService,
    private readonly frameService: VideoFrameService,
    private readonly sceneHtmlService: VideoSceneHtmlService,
    private readonly composeService: VideoComposeService,
    private readonly deepSeekService: DeepSeekService,
  ) {}

  /**
   * 执行 P1~P6 全流程，产出 mp4 与 meta.json
   */
  async run(options: RunVideoPipelineOptions = {}): Promise<VideoMeta> {
    this.deepSeekService.resetTokenUsage();
    try {
      const meta = await this.runPipeline(options);
      const usage = this.deepSeekService.consumeTokenUsage();
      this.logTokenUsageSummary(usage);
      return usage ? { ...meta, tokenUsage: usage } : meta;
    } finally {
      this.deepSeekService.resetTokenUsage();
    }
  }

  /** 打印本次流程的 AI token 用量汇总 */
  private logTokenUsageSummary(usage: TokenUsageSummary | null): void {
    if (!usage) {
      this.logger.log('本次流程未使用 AI 接口，无 token 消耗');
      return;
    }
    this.logger.log(
      `===== AI Token 汇总：共 ${usage.calls} 次 LLM 调用，输入 ${usage.promptTokens} + 输出 ${usage.completionTokens} = 总计 ${usage.totalTokens} tokens =====`,
    );
    for (const line of usage.detail) {
      this.logger.log(`[AI Token 明细] ${line}`);
    }
  }

  private async runPipeline(
    options: RunVideoPipelineOptions = {},
  ): Promise<VideoMeta> {
    const date = options.date || moment().format('YYYY-MM-DD');
    const workdir = path.join(process.cwd(), 'output', 'videos', date);
    fs.mkdirSync(workdir, { recursive: true });

    // 全流程统一的 LLM 模型：参数 > 配置 video.modelType > 默认 flash
    // 直接写入各服务的 modelType 属性，服务内部所有 LLM 调用统一取该值
    const modelType =
      options.modelType ||
      this.configService.get<'flash' | 'pro'>('video.modelType') ||
      'flash';
    this.scriptService.modelType = modelType;
    this.audioService.modelType = modelType;
    this.sceneHtmlService.modelType = modelType;
    const thinking = options.thinking ?? false;
    this.scriptService.thinking = thinking;
    this.audioService.thinking = thinking;
    this.sceneHtmlService.thinking = thinking;

    const startedAt = Date.now();
    const stages = PIPELINE_STAGE_NAMES;
    const startIndex = this.resolveStartStage(options.from);
    this.logger.log(
      `开始生成视频：${date}，共 ${stages.length} 个阶段${
        startIndex > 0
          ? `，从阶段 ${startIndex + 1}（${stages[startIndex]}）开始`
          : ''
      }，LLM 模型 ${modelType}（thinking ${
        thinking ? '开启' : '关闭'
      }），工作目录 ${workdir}`,
    );

    for (let index = 0; index < startIndex; index++) {
      this.logger.log(
        `跳过阶段 ${index + 1}/${stages.length} ${stages[index]}（--from ${options.from}）`,
      );
    }

    let stageIndex = startIndex;
    const nextStage = () => {
      const name = stages[stageIndex++];
      this.logger.log(
        `===== [阶段 ${stageIndex}/${stages.length}] ${name} 开始 =====`,
      );
      return name;
    };

    let source: VideoSource | undefined;
    if (startIndex <= 0) {
      source = await this.withRetry(nextStage(), () =>
        this.scriptService.fetchSource(),
      );
      fs.writeFileSync(
        path.join(workdir, 'raw.json'),
        JSON.stringify({ date, ...source }, null, 2),
        'utf-8',
      );
      this.logger.log(
        `[阶段 ${stageIndex}/${stages.length}] 取数完成：${source.total} 条新闻`,
      );
    }

    let script: VideoScript;
    if (startIndex <= 1) {
      if (!source) {
        source = this.readRawSource(workdir);
        if (!source) {
          throw new Error(
            `未找到 ${path.join(workdir, 'raw.json')}，无法从剧本阶段开始，请先执行取数阶段或去掉 --from`,
          );
        }
      }
      script = await this.withRetry(nextStage(), () =>
        this.scriptService.buildScript(source!, date, workdir),
      );
      this.logger.log(
        `[阶段 ${stageIndex}/${stages.length}] 剧本完成：${script.scenes.length} 个场景`,
      );
    } else {
      script = this.readScript(workdir);
      this.logger.log(`复用已有剧本：${path.join(workdir, 'script.json')}`);
    }

    if (startIndex <= 2) {
      if (!source) {
        source = this.readRawSource(workdir);
        if (!source) {
          throw new Error(
            `未找到 ${path.join(workdir, 'raw.json')}，无法执行页面画面阶段，请先执行取数阶段或去掉 --from`,
          );
        }
      }
      await this.withRetry(nextStage(), () =>
        this.sceneHtmlService.generateSceneBodies(script, source, workdir),
      );
    }

    let audios: SceneAudio[];
    if (startIndex <= 3) {
      audios = await this.withRetry(nextStage(), () =>
        this.audioService.synthesize(script, workdir),
      );
    } else {
      audios = await this.loadExistingAudios(script, workdir);
      this.logger.log(`复用已有配音与字幕：${audios.length} 个场景`);
    }

    let frames: SceneFrame[];
    if (startIndex <= 3) {
      frames = await this.withRetry(nextStage(), () =>
        this.frameService.renderScenes(script, workdir),
      );
    } else {
      frames = this.loadExistingFrames(script, workdir);
      this.logger.log(`复用已有画面截图：${frames.length} 张`);
    }

    if (startIndex <= 4) {
      await this.withRetry(nextStage(), () =>
        this.frameService.renderCover(script, workdir),
      );
    }

    const { videoPath, duration } = await this.withRetry(nextStage(), () =>
      this.composeService.compose(script, frames, audios, workdir),
    );

    const rawSource = source || this.readRawSource(workdir);
    const meta: VideoMeta = {
      date,
      videoPath,
      duration,
      sceneCount: script.scenes.length,
      sourceCount: rawSource?.total ?? 0,
      voice:
        this.configService.get<string>('video.voice') || 'zh-CN-XiaohanNeural',
      elapsedMs: Date.now() - startedAt,
    };

    fs.writeFileSync(
      path.join(workdir, 'meta.json'),
      JSON.stringify(meta, null, 2),
      'utf-8',
    );

    this.logger.log(
      `视频生成完成：${videoPath}（${duration.toFixed(1)}s，总耗时 ${(
        meta.elapsedMs / 1000
      ).toFixed(0)}s）`,
    );

    return meta;
  }

  private resolveStartStage(from?: string): number {
    if (!from) {
      return 0;
    }
    const key = String(from).trim().toLowerCase();
    const index = PIPELINE_STAGE_ALIASES[key];
    if (index === undefined) {
      throw new Error(
        `未知的起始阶段 "${from}"，可选：${PIPELINE_STAGE_KEYS.join('/')} 或 1~6`,
      );
    }
    return index;
  }

  private readRawSource(workdir: string): VideoSource | null {
    const rawPath = path.join(workdir, 'raw.json');
    if (!fs.existsSync(rawPath)) {
      return null;
    }
    return JSON.parse(fs.readFileSync(rawPath, 'utf-8')) as VideoSource;
  }

  private readScript(workdir: string): VideoScript {
    const scriptPath = path.join(workdir, 'script.json');
    if (!fs.existsSync(scriptPath)) {
      throw new Error(
        `未找到 ${scriptPath}，无法从当前阶段开始，请先执行剧本阶段或去掉 --from`,
      );
    }
    return JSON.parse(fs.readFileSync(scriptPath, 'utf-8')) as VideoScript;
  }

  private async loadExistingAudios(
    script: VideoScript,
    workdir: string,
  ): Promise<SceneAudio[]> {
    const audios: SceneAudio[] = [];
    for (const scene of script.scenes) {
      const audioPath = path.join(workdir, 'audio', `${scene.id}.mp3`);
      const subtitlePath = `audio/${scene.id}.srt`;
      if (!fs.existsSync(audioPath)) {
        throw new Error(
          `缺少配音 ${audioPath}，无法从当前阶段开始，请先执行配音阶段或去掉 --from`,
        );
      }
      if (!fs.existsSync(path.join(workdir, subtitlePath))) {
        throw new Error(
          `缺少字幕 ${subtitlePath}，无法从当前阶段开始，请先执行配音阶段或去掉 --from`,
        );
      }
      audios.push({
        sceneId: scene.id,
        audioPath,
        subtitlePath,
        duration: await probeDuration(audioPath),
        cues: [],
      });
    }
    return audios;
  }

  private loadExistingFrames(
    script: VideoScript,
    workdir: string,
  ): SceneFrame[] {
    return script.scenes.map((scene) => {
      const framePath = path.join(workdir, 'frames', `${scene.id}.png`);
      if (!fs.existsSync(framePath)) {
        throw new Error(
          `缺少截图 ${framePath}，无法从当前阶段开始，请先执行画面截图阶段或去掉 --from`,
        );
      }
      return { sceneId: scene.id, framePath };
    });
  }

  private async withRetry<T>(
    stage: string,
    task: () => Promise<T>,
  ): Promise<T> {
    try {
      return await task();
    } catch (error) {
      this.logger.warn(`${stage}失败，重试一次: ${this.errorMessage(error)}`);
      return await task();
    }
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : 'unknown error';
  }
}
