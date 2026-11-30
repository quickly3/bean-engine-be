import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs';
import * as path from 'path';
import moment from 'moment';
import { VideoScriptService } from './videoScript.service';
import { VideoAudioService } from './videoAudio.service';
import { VideoFrameService } from './videoFrame.service';
import { VideoComposeService } from './videoCompose.service';
import { VideoMeta } from './video.types';

export interface RunVideoPipelineOptions {
  date?: string;
}

@Injectable()
export class VideoPipelineService {
  private readonly logger = new Logger(VideoPipelineService.name);

  constructor(
    private readonly configService: ConfigService,
    private readonly scriptService: VideoScriptService,
    private readonly audioService: VideoAudioService,
    private readonly frameService: VideoFrameService,
    private readonly composeService: VideoComposeService,
  ) {}

  /**
   * 执行 P1~P6 全流程，产出 mp4 与 meta.json
   */
  async run(options: RunVideoPipelineOptions = {}): Promise<VideoMeta> {
    const date = options.date || moment().format('YYYY-MM-DD');
    const workdir = path.join(process.cwd(), 'output', 'videos', date);
    fs.mkdirSync(workdir, { recursive: true });

    const startedAt = Date.now();
    const stages = ['取数', '剧本改写', '配音', '画面截图', '封面', '合成质检'];
    this.logger.log(
      `开始生成视频：${date}，共 ${stages.length} 个阶段，工作目录 ${workdir}`,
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
      this.scriptService.fetchSource(20),
    );
    fs.writeFileSync(
      path.join(workdir, 'raw.json'),
      JSON.stringify({ date, ...source }, null, 2),
      'utf-8',
    );
    this.logger.log(
      `[阶段 ${stageIndex}/${stages.length}] 取数完成：${source.total} 条新闻，${source.byCategory.length} 个分类`,
    );

    const script = await this.withRetry(nextStage(), () =>
      this.scriptService.buildScript(source, date, workdir),
    );
    this.logger.log(
      `[阶段 ${stageIndex}/${stages.length}] 剧本完成：${script.scenes.length} 个场景`,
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
        this.configService.get<string>('video.voice') || 'zh-CN-YunxiNeural',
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
