import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { execFile } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { promisify } from 'util';
import { probeDuration } from './utils/ffmpeg.util';
import {
  SCENE_PADDING_SECONDS,
  SUBTITLE_FILE_NAME,
  SceneAudio,
  SubtitleCue,
  VideoScript,
} from './video.types';

const execFileAsync = promisify(execFile);

const MAX_BUFFER = 10 * 1024 * 1024;
const TTS_ATTEMPTS = 3;

/** 单条字幕最大字数，超出自动切为下一条 */
const MAX_CUE_CHARS = 16;

/** 产生语音停顿的标点，计时时长权重放大 */
const PAUSE_CHARS = new Set([
  '。',
  '！',
  '？',
  '；',
  '，',
  '、',
  '：',
  '!',
  '?',
  ';',
  ',',
  ':',
  '.',
]);

@Injectable()
export class VideoAudioService {
  private readonly logger = new Logger(VideoAudioService.name);

  constructor(private readonly configService: ConfigService) {}

  /**
   * P3：逐场景调用 edge-tts 生成配音，并根据 narration 切分生成全局 subtitles.srt。
   * 字幕不依赖 edge-tts 的 SRT 输出，保证每个场景必有字幕且文本与播讲稿一致。
   */
  async synthesize(
    script: VideoScript,
    workdir: string,
  ): Promise<SceneAudio[]> {
    const audioDir = path.join(workdir, 'audio');
    fs.mkdirSync(audioDir, { recursive: true });

    const python = this.configService.get<string>('video.python') || 'python';
    const voice =
      this.configService.get<string>('video.voice') || 'zh-CN-YunxiNeural';
    const fallbackVoice =
      this.configService.get<string>('video.fallbackVoice') ||
      'zh-CN-XiaoxiaoNeural';
    const rate = this.configService.get<string>('video.rate') || '+8%';

    const audios: SceneAudio[] = [];
    const globalCues: SubtitleCue[] = [];
    let offset = 0;
    const total = script.scenes.length;
    const stageStart = Date.now();

    for (const [index, scene] of script.scenes.entries()) {
      const mediaPath = path.join(audioDir, `${scene.id}.mp3`);

      this.logProgress(
        `配音 ${index + 1}/${total}`,
        `${scene.id}（${scene.narration.length} 字）`,
        stageStart,
      );
      await this.speak(
        scene.narration,
        mediaPath,
        python,
        voice,
        fallbackVoice,
        rate,
      );

      const duration = await probeDuration(mediaPath);
      const cues = this.buildCues(scene.narration, duration);

      for (const cue of cues) {
        globalCues.push({
          start: cue.start + offset,
          end: cue.end + offset,
          text: cue.text,
        });
      }

      audios.push({
        sceneId: scene.id,
        audioPath: mediaPath,
        duration,
        cues,
      });

      offset += duration + SCENE_PADDING_SECONDS;
    }

    fs.writeFileSync(
      path.join(workdir, SUBTITLE_FILE_NAME),
      this.formatSrt(globalCues),
      'utf-8',
    );
    this.logger.log(
      `配音完成：${audios.length}/${total} 个场景，耗时 ${this.elapsed(stageStart)}`,
    );

    return audios;
  }

  /** 打印形如 [配音 3/12] xxx（已耗时 1m12s） 的进度日志 */
  private logProgress(label: string, detail: string, stageStart: number) {
    this.logger.log(
      `[${label}] ${detail}（已耗时 ${this.elapsed(stageStart)}）`,
    );
  }

  private elapsed(startMs: number): string {
    const seconds = Math.floor((Date.now() - startMs) / 1000);
    if (seconds < 60) {
      return `${seconds}s`;
    }
    return `${Math.floor(seconds / 60)}m${seconds % 60}s`;
  }

  private async speak(
    text: string,
    mediaPath: string,
    python: string,
    voice: string,
    fallbackVoice: string,
    rate: string,
  ): Promise<void> {
    const textPath = `${mediaPath}.txt`;
    fs.writeFileSync(textPath, text, 'utf-8');

    try {
      await this.speakWithRetry(python, textPath, mediaPath, voice, rate);
    } catch (error) {
      this.logger.warn(
        `主音色 ${voice} 合成失败，改用备选音色 ${fallbackVoice}: ${this.errorMessage(error)}`,
      );
      await this.speakWithRetry(
        python,
        textPath,
        mediaPath,
        fallbackVoice,
        rate,
      );
    }
  }

  private async speakWithRetry(
    python: string,
    textPath: string,
    mediaPath: string,
    voice: string,
    rate: string,
  ): Promise<void> {
    const args = [
      '-m',
      'edge_tts',
      '-f',
      textPath,
      '-v',
      voice,
      `--rate=${rate}`,
      '--write-media',
      mediaPath,
      '--no-progress',
    ];

    let lastError: unknown;
    for (let attempt = 1; attempt <= TTS_ATTEMPTS; attempt++) {
      try {
        await execFileAsync(python, args, {
          timeout: 120_000,
          maxBuffer: MAX_BUFFER,
        });
        return;
      } catch (error) {
        lastError = error;
        this.logger.warn(
          `edge-tts 第 ${attempt}/${TTS_ATTEMPTS} 次失败: ${this.errorMessage(error)}`,
        );
        if (attempt < TTS_ATTEMPTS) {
          await this.sleep(2000 * attempt);
        }
      }
    }

    throw new Error(`edge-tts 合成失败: ${this.errorMessage(lastError)}`);
  }

  /**
   * 把一段旁白按音频时长切分为多条单行字幕：
   * - 先按标点断句，超长再按 MAX_CUE_CHARS 硬切，并合并相邻过短的片段；
   * - 时长按字数加权分配（标点权重更高以模拟停顿），保证铺满整个音频时长。
   */
  private buildCues(text: string, duration: number): SubtitleCue[] {
    const segments = this.splitNarration(text);
    if (!segments.length || duration <= 0) {
      return [];
    }

    const weights = segments.map((seg) =>
      [...seg].reduce((sum, ch) => sum + (PAUSE_CHARS.has(ch) ? 2 : 1), 0),
    );
    const totalWeight = weights.reduce((sum, w) => sum + w, 0);

    const cues: SubtitleCue[] = [];
    let cursor = 0;
    segments.forEach((seg, index) => {
      const start = cursor;
      // 最后一条直接对齐音频末尾，消除累积误差
      cursor =
        index === segments.length - 1
          ? duration
          : Math.min(duration, cursor + (duration * weights[index]) / totalWeight);
      if (cursor > start) {
        cues.push({ start, end: cursor, text: seg });
      }
    });

    return cues;
  }

  /** 按标点断句并限制单条字数，返回不含换行的单行片段 */
  private splitNarration(text: string): string[] {
    const normalized = text.replace(/\s+/g, ' ').trim();
    if (!normalized) {
      return [];
    }

    // 1. 在标点后断句
    const sentences: string[] = [];
    let current = '';
    for (const ch of normalized) {
      current += ch;
      if (PAUSE_CHARS.has(ch)) {
        sentences.push(current);
        current = '';
      }
    }
    if (current) {
      sentences.push(current);
    }

    // 2. 超长句按 MAX_CUE_CHARS 硬切
    const limited: string[] = [];
    for (const sentence of sentences) {
      for (let i = 0; i < sentence.length; i += MAX_CUE_CHARS) {
        const piece = sentence.slice(i, i + MAX_CUE_CHARS).trim();
        if (piece) {
          limited.push(piece);
        }
      }
    }

    // 3. 相邻片段能合并则合并，避免字幕过短闪烁
    const cues: string[] = [];
    for (const piece of limited) {
      const prev = cues[cues.length - 1];
      if (prev && prev.length + piece.length <= MAX_CUE_CHARS) {
        cues[cues.length - 1] = prev + piece;
      } else {
        cues.push(piece);
      }
    }

    return cues;
  }

  private formatSrt(cues: SubtitleCue[]): string {
    return cues
      .map((cue, index) => {
        const start = this.formatSrtTime(cue.start);
        const end = this.formatSrtTime(cue.end);
        return `${index + 1}\n${start} --> ${end}\n${cue.text}\n`;
      })
      .join('\n');
  }

  private formatSrtTime(seconds: number): string {
    const totalMs = Math.max(0, Math.round(seconds * 1000));
    const ms = totalMs % 1000;
    const totalSeconds = Math.floor(totalMs / 1000);
    const h = Math.floor(totalSeconds / 3600);
    const m = Math.floor((totalSeconds % 3600) / 60);
    const s = totalSeconds % 60;
    return `${this.pad(h, 2)}:${this.pad(m, 2)}:${this.pad(s, 2)},${this.pad(ms, 3)}`;
  }

  private pad(value: number, length: number): string {
    return String(value).padStart(length, '0');
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private errorMessage(error: unknown): string {
    const err = error as { stderr?: string; message?: string };
    const stderr = (err?.stderr || '').trim();
    if (stderr) {
      return stderr.split('\n').slice(-3).join(' | ');
    }
    return err?.message || 'unknown error';
  }
}
