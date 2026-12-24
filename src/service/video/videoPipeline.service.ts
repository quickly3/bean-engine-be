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
import { VideoMeta, TokenUsageSummary } from './video.types';
import { DeepSeekService } from 'src/service/ai/deepseek.service';

export interface RunVideoPipelineOptions {
  date?: string;
  /** 本流程所有 LLM 调用使用的模型，默认 flash */
  modelType?: 'flash' | 'pro';
  /** 是否开启 LLM thinking 模式，默认关闭 */
  thinking?: boolean;
}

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
    const stages = [
      '取数',
      '剧本改写',
      '页面画面',
      '配音',
      '画面截图',
      '封面',
      '合成质检',
    ];
    this.logger.log(
      `开始生成视频：${date}，共 ${stages.length} 个阶段，LLM 模型 ${modelType}（thinking ${
        thinking ? '开启' : '关闭'
      }），工作目录 ${workdir}`,
    );

    let stageIndex = 0;
    const nextStage = () => {
      const name = stages[stageIndex++];
      this.logger.log(
        `===== [阶段 ${stageIndex}/${stages.length}] ${name} 开始 =====`,
      );
      return name;
    };

    const source = await this.withRetry(nextStage(), () =>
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

    const script = await this.withRetry(nextStage(), () =>
      this.scriptService.buildScript(source, date, workdir),
    );
    this.logger.log(
      `[阶段 ${stageIndex}/${stages.length}] 剧本完成：${script.scenes.length} 个场景`,
    );

    await this.withRetry(nextStage(), () =>
      this.sceneHtmlService.generateSceneBodies(script, source, workdir),
    );

    const audios = await this.withRetry(nextStage(), () =>
      this.audioService.synthesize(script, workdir),
    );

    const frames = await this.withRetry(nextStage(), () =>
      this.frameService.renderScenes(script, workdir),
    );

    await this.withRetry(nextStage(), () =>
      this.frameService.renderCover(script, workdir),
    );

    const { videoPath, duration } = await this.withRetry(nextStage(), () =>
      this.composeService.compose(script, frames, audios, workdir),
    );

    const meta: VideoMeta = {
      date,
      videoPath,
      duration,
      sceneCount: script.scenes.length,
      sourceCount: source.total,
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
