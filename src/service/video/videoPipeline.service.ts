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
import { VideoBilibiliService } from './videoBilibili.service';
import {
  BILIBILI_FILE_NAME,
  SceneAudio,
  SceneFrame,
  TokenUsageSummary,
  VideoMeta,
  VideoScript,
  VideoSource,
} from './video.types';

import { DeepSeekService } from 'src/service/ai/deepseek.service';
import { HackNewsVideoSelectionService } from 'src/service/hacknews/hackNewsVideoSelection.service';
import { probeDuration } from './utils/ffmpeg.util';

export interface RunVideoPipelineOptions {
  date?: string;
  /** 本流程所有 LLM 调用使用的模型，默认 flash */
  modelType?: 'flash' | 'pro';
  /** 是否开启 LLM thinking 模式，默认关闭 */
  thinking?: boolean;
  /** 从指定阶段开始执行：dimensions/fetch/script/art/audio/frames/cover/compose/bilibili/bilibiliCover 或 1~10 */
  from?: string;
}

const PIPELINE_STAGE_NAMES = [
  '维度打分',
  '取数',
  '剧本改写',
  '页面画面',
  '配音',
  '画面截图',
  '封面',
  '合成质检',
  'B站简介',
  'B站封面',
];
const PIPELINE_STAGE_KEYS = [
  'dimensions',
  'fetch',
  'script',
  'art',
  'audio',
  'frames',
  'cover',
  'compose',
  'bilibili',
  'bilibiliCover',
];
const PIPELINE_STAGE_ALIASES: Record<string, number> = {
  '1': 0,
  dimensions: 0,
  维度: 0,
  维度打分: 0,
  '2': 1,
  fetch: 1,
  取数: 1,
  '3': 2,
  script: 2,
  剧本: 2,
  剧本改写: 2,
  '4': 3,
  art: 3,
  页面画面: 3,
  '5': 4,
  audio: 4,
  配音: 4,
  '6': 5,
  frames: 5,
  画面: 5,
  画面截图: 5,
  '7': 6,
  cover: 6,
  封面: 6,
  '8': 7,
  compose: 7,
  合成: 7,
  合成质检: 7,
  '9': 8,
  bilibili: 8,
  b站: 8,
  简介: 8,
  B站简介: 8,
  '10': 9,
  bilibilicover: 9,
  b站封面: 9,
  B站封面: 9,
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
    private readonly bilibiliService: VideoBilibiliService,
    private readonly deepSeekService: DeepSeekService,
    private readonly selectionService: HackNewsVideoSelectionService,
  ) {}

  /**
   * 执行全流程，产出 mp4 与 meta.json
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
    this.bilibiliService.modelType = modelType;
    const thinking = options.thinking ?? false;
    this.scriptService.thinking = thinking;
    this.audioService.thinking = thinking;
    this.sceneHtmlService.thinking = thinking;
    this.bilibiliService.thinking = thinking;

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

    if (startIndex <= 0) {
      const reportDate = this.selectionService.getReportDateForVideoDate(date);
      const dimensionResult = await this.withRetry(nextStage(), () =>
        this.selectionService.analyzeCandidates(reportDate),
      );
      this.logger.log(
        `[阶段 ${stageIndex}/${stages.length}] dimensions 生成完成：候选日期 ${reportDate}，候选 ${dimensionResult.total} 条，跳过(已有) ${dimensionResult.skipped} 条，新生成 ${dimensionResult.analyzedNow} 条，失败 ${dimensionResult.failed} 条`,
      );
      if (dimensionResult.failed > 0) {
        this.logger.warn(
          `dimensions 仍有 ${dimensionResult.failed} 条未生成，将在下次运行时重试`,
        );
      }
    }

    let source: VideoSource | undefined;
    if (startIndex <= 1) {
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
    if (startIndex <= 2) {
      if (!source) {
        source = this.readRawSource(workdir);
        if (!source) {
          throw new Error(
            `未找到 ${path.join(workdir, 'raw.json')}，无法从剧本阶段开始，请先执行取数阶段或去掉 --from`,
          );
        }
      }
      script = await this.withRetry(nextStage(), () =>
        // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion
        this.scriptService.buildScript(source!, date, workdir),
      );
      this.logger.log(
        `[阶段 ${stageIndex}/${stages.length}] 剧本完成：${script.scenes.length} 个场景`,
      );
    } else {
      script = this.readScript(workdir);
      this.logger.log(`复用已有剧本：${path.join(workdir, 'script.json')}`);
    }

    if (startIndex <= 3) {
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
    if (startIndex <= 4) {
      audios = await this.withRetry(nextStage(), () =>
        this.audioService.synthesize(script, workdir),
      );
    } else {
      audios = await this.loadExistingAudios(script, workdir);
      this.logger.log(`复用已有配音与字幕：${audios.length} 个场景`);
    }

    let frames: SceneFrame[];
    if (startIndex <= 5) {
      frames = await this.withRetry(nextStage(), () =>
        this.frameService.renderScenes(script, workdir),
      );
    } else {
      frames = this.loadExistingFrames(script, workdir);
      this.logger.log(`复用已有画面截图：${frames.length} 张`);
    }

    if (startIndex <= 6) {
      await this.withRetry(nextStage(), () =>
        this.frameService.renderCover(script, workdir),
      );
    }

    const { videoPath, duration } = await this.withRetry(nextStage(), () =>
      this.composeService.compose(script, frames, audios, workdir),
    );

    const rawSource = source || this.readRawSource(workdir);

    let bilibiliPath: string | undefined;
    if (startIndex <= 8) {
      const info = await this.withRetry(nextStage(), () =>
        this.bilibiliService.generateDesc(script, rawSource, workdir),
      );
      bilibiliPath = path.join(workdir, BILIBILI_FILE_NAME);
      this.logger.log(
        `[阶段 ${stageIndex}/${stages.length}] B站简介完成：${bilibiliPath}（分区 ${info.分区}/${info.二级分区}，标签 ${info.标签.length} 个）`,
      );
    }

    let bilibiliCoverPath: string | undefined;
    if (startIndex <= 9) {
      bilibiliCoverPath = await this.withRetry(nextStage(), () =>
        this.bilibiliService.generateCover(script, workdir),
      );
      this.logger.log(
        `[阶段 ${stageIndex}/${stages.length}] B站封面完成：${bilibiliCoverPath}`,
      );
    }

    const ttsProvider =
      this.configService.get<string>('video.ttsProvider') || 'kokoro';
    const meta: VideoMeta = {
      date,
      videoPath,
      duration,
      sceneCount: script.scenes.length,
      sourceCount: rawSource?.total ?? 0,
      ttsProvider,
      voice:
        this.configService.get<string>('video.voice') ||
        (ttsProvider === 'kokoro' ? 'zf_044' : 'zh-CN-XiaoxiaoNeural'),
      elapsedMs: Date.now() - startedAt,
      bilibiliPath,
      bilibiliCoverPath,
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
        `未知的起始阶段 "${from}"，可选：${PIPELINE_STAGE_KEYS.join('/')} 或 1~10`,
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
