import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs';
import * as path from 'path';
import { hasAudioStream, probeDuration, runFfmpeg } from './utils/ffmpeg.util';
import {
  SCENE_PADDING_SECONDS,
  SceneAudio,
  SceneFrame,
  VideoScript,
} from './video.types';

const FPS = 30;
// ffmpeg subtitles 滤镜的 ASS 坐标系默认为 384x288，FontSize 会按 3.75 倍缩放到 1080p
// FontSize=18 实际约 67px；WrapStyle=2 禁止自动换行，配合单条 16 字上限保证字幕永远单行
// 画面为浅色纸底（杂志编辑风），字幕用深色字、无描边；底部中央为字幕净空区
const SUBTITLE_STYLE =
  'FontName=Microsoft YaHei,FontSize=18,PrimaryColour=&H00141414,OutlineColour=&H00000000,BorderStyle=1,Outline=0,Shadow=0,Alignment=2,MarginV=16,WrapStyle=2';

/** 背景音乐淡入/淡出时长（秒） */
const BGM_FADE_IN_SECONDS = 1.5;
const BGM_FADE_OUT_SECONDS = 3;
/** BGM 柔化均衡：切掉低频浑浊与 3kHz 附近抢口播的中高频，降低高频刺耳感 */
const BGM_EQ_FILTER =
  'highpass=f=90,equalizer=f=3200:t=q:w=1.2:g=-3.5,treble=g=-2.5:f=6000';
/** 侧链压低参数：人声出现时压低 BGM，并适度延长 release 避免句间停顿中音乐回弹“一涌一涌” */
const BGM_DUCK_FILTER =
  'sidechaincompress=threshold=0.035:ratio=3.5:attack=20:release=650:makeup=1';

export interface ComposeResult {
  videoPath: string;
  duration: number;
}

@Injectable()
export class VideoComposeService {
  private readonly logger = new Logger(VideoComposeService.name);

  constructor(private readonly configService: ConfigService) {}

  /**
   * P5/P6：逐场景合成片段（含本地字幕烧录）→ 拼接 → 统一响度 → 质检
   */
  async compose(
    script: VideoScript,
    frames: SceneFrame[],
    audios: SceneAudio[],
    workdir: string,
  ): Promise<ComposeResult> {
    const segDir = path.join(workdir, 'segs');
    fs.mkdirSync(segDir, { recursive: true });

    const frameMap = new Map(frames.map((frame) => [frame.sceneId, frame]));
    const audioMap = new Map(audios.map((audio) => [audio.sceneId, audio]));
    const concatLines: string[] = [];
    const total = script.scenes.length;
    const stageStart = Date.now();

    for (const [index, scene] of script.scenes.entries()) {
      const frame = frameMap.get(scene.id);
      const audio = audioMap.get(scene.id);
      if (!frame || !audio) {
        throw new Error(`场景 ${scene.id} 缺少画面或配音产物`);
      }

      const duration = audio.duration + SCENE_PADDING_SECONDS;
      const segmentName = `segs/${scene.id}.mp4`;

      this.logProgress(
        `片段合成 ${index + 1}/${total}`,
        `${scene.id}（${duration.toFixed(2)}s）`,
        stageStart,
      );
      // 字幕按场景本地时间轴逐片段烧录（词级时间戳相对片段起点），杜绝拼接后的累积漂移；
      // apad 把音频补齐到片段时长，保证音视频流等长，后续场景语音不会提前于画面
      await runFfmpeg(
        [
          '-loop',
          '1',
          '-framerate',
          String(FPS),
          '-i',
          `frames/${scene.id}.png`,
          '-i',
          `audio/${scene.id}.mp3`,
          '-vf',
          `scale=1920:1080,format=yuv420p,subtitles=${audio.subtitlePath}:force_style='${SUBTITLE_STYLE}'`,
          '-af',
          'apad',
          '-map',
          '0:v',
          '-map',
          '1:a',
          '-t',
          duration.toFixed(3),
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-crf',
          '20',
          '-c:a',
          'aac',
          '-b:a',
          '192k',
          '-ar',
          '48000',
          '-ac',
          '2',
          segmentName,
        ],
        { cwd: workdir },
      );

      concatLines.push(`file '${segmentName}'`);
    }

    fs.writeFileSync(
      path.join(workdir, 'concat.txt'),
      concatLines.join('\n') + '\n',
      'utf-8',
    );

    this.logProgress('拼接', `${total} 个片段合并`, stageStart);
    await runFfmpeg(
      [
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        'concat.txt',
        '-c',
        'copy',
        'merged.mp4',
      ],
      { cwd: workdir },
    );

    const outputName = `daily-report-${script.date}.mp4`;
    const bgmPath = this.resolveBgmPath();
    const bgmVolume = this.resolveBgmVolume();
    const useBgm = Boolean(bgmPath) && bgmVolume > 0;

    this.logProgress(
      '成片',
      useBgm ? '混入背景音乐并统一响度' : '统一响度',
      stageStart,
    );
    if (bgmPath && bgmVolume > 0) {
      const mergedPath = path.join(workdir, 'merged.mp4');
      const totalDuration = await probeDuration(mergedPath);
      await this.mixWithBgm(
        mergedPath,
        bgmPath,
        bgmVolume,
        totalDuration,
        outputName,
        workdir,
      );
    } else {
      await runFfmpeg(
        [
          '-i',
          'merged.mp4',
          '-af',
          'loudnorm=I=-16:TP=-1.5:LRA=11',
          '-c:v',
          'copy',
          '-c:a',
          'aac',
          '-b:a',
          '192k',
          '-ar',
          '48000',
          '-movflags',
          '+faststart',
          outputName,
        ],
        { cwd: workdir },
      );
    }

    const videoPath = path.join(workdir, outputName);
    const duration = await this.qualityCheck(videoPath);
    this.logProgress('质检', `时长 ${duration.toFixed(1)}s`, stageStart);

    return { videoPath, duration };
  }

  /**
   * 把循环铺满全片的背景音乐与人声混合：
   * 人声作为侧链信号自动压低 BGM，首尾淡入淡出，最后统一响度。
   */
  private async mixWithBgm(
    mergedPath: string,
    bgmPath: string,
    bgmVolume: number,
    duration: number,
    outputName: string,
    workdir: string,
  ): Promise<void> {
    const fadeIn = Math.min(BGM_FADE_IN_SECONDS, duration / 2);
    const fadeOut = Math.min(BGM_FADE_OUT_SECONDS, duration);
    const fadeOutStart = Math.max(0, duration - fadeOut);
    const voiceVolume = this.resolveVoiceVolume();
    const filter = [
      `[0:a]aformat=sample_rates=48000:channel_layouts=stereo,asplit=2[voiceRaw][sidechain]`,
      `[voiceRaw]volume=${voiceVolume.toFixed(3)}[voice]`,
      `[1:a]aformat=sample_rates=48000:channel_layouts=stereo,atrim=0:${duration.toFixed(
        3,
      )},asetpts=PTS-STARTPTS,volume=${bgmVolume.toFixed(
        3,
      )},${BGM_EQ_FILTER},afade=t=in:st=0:d=${fadeIn.toFixed(
        3,
      )},afade=t=out:st=${fadeOutStart.toFixed(3)}:d=${fadeOut.toFixed(
        3,
      )}[bgm]`,
      `[bgm][sidechain]${BGM_DUCK_FILTER}[duck]`,
      '[voice][duck]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11[aout]',
    ].join(';');

    await runFfmpeg(
      [
        '-i',
        mergedPath,
        '-stream_loop',
        '-1',
        '-i',
        bgmPath,
        '-filter_complex',
        filter,
        '-map',
        '0:v',
        '-map',
        '[aout]',
        '-c:v',
        'copy',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-ar',
        '48000',
        '-movflags',
        '+faststart',
        outputName,
      ],
      { cwd: workdir },
    );
  }

  /** 背景音乐路径：相对路径按项目根目录解析，文件缺失时跳过 BGM */
  private resolveBgmPath(): string | undefined {
    const configured = this.configService.get<string>('video.bgmPath');
    if (!configured) {
      return undefined;
    }
    const fullPath = path.isAbsolute(configured)
      ? configured
      : path.resolve(process.cwd(), configured);
    if (!fs.existsSync(fullPath)) {
      this.logger.warn(`背景音乐不存在，跳过 BGM：${fullPath}`);
      return undefined;
    }
    return fullPath;
  }

  /** 背景音乐线性音量（video.bgmVolume，0 表示关闭） */
  private resolveBgmVolume(): number {
    const volume = this.configService.get<number>('video.bgmVolume');
    if (typeof volume !== 'number' || !Number.isFinite(volume)) {
      return 0.11;
    }
    return Math.min(Math.max(volume, 0), 1);
  }

  /** 人声线性音量（video.voiceVolume，默认 0.75，让 BGM 相对更清晰） */
  private resolveVoiceVolume(): number {
    const volume = this.configService.get<number>('video.voiceVolume');
    if (typeof volume !== 'number' || !Number.isFinite(volume)) {
      return 1;
    }
    return Math.min(Math.max(volume, 0), 1);
  }

  /** 打印形如 [片段合成 5/12] s05（已耗时 1m03s） 的进度日志 */
  private logProgress(label: string, detail: string, stageStart: number) {
    const seconds = Math.floor((Date.now() - stageStart) / 1000);
    const timeText =
      seconds < 60
        ? `${seconds}s`
        : `${Math.floor(seconds / 60)}m${seconds % 60}s`;
    this.logger.log(`[${label}] ${detail}（已耗时 ${timeText}）`);
  }

  private async qualityCheck(videoPath: string): Promise<number> {
    if (!fs.existsSync(videoPath)) {
      throw new Error(`成品不存在: ${videoPath}`);
    }

    const duration = await probeDuration(videoPath);
    if (!(await hasAudioStream(videoPath))) {
      throw new Error('成品缺少音频流');
    }
    if (duration < 30) {
      throw new Error(`成片过短: ${duration.toFixed(1)}s`);
    }

    // 边听边读结构：要点由观众自读，口播更短，目标区间相应下调
    if (duration < 90 || duration > 240) {
      this.logger.warn(
        `成片时长 ${duration.toFixed(1)}s 不在 1.5~4 分钟目标区间内`,
      );
    }

    this.logger.log(`质检通过：${duration.toFixed(1)}s`);
    return duration;
  }
}
