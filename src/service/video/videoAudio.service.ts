import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { execFile } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { promisify } from 'util';
import { DeepSeekService } from 'src/service/ai/deepseek.service';
import { VIDEO_SUBTITLE_SEGMENT_PROMPT } from 'src/prompts/video-script.prompt';
import { probeDuration } from './utils/ffmpeg.util';
import {
  SCENE_PADDING_SECONDS,
  SUBTITLE_FILE_NAME,
  SUBTITLE_TEXT_FILE_NAME,
  SceneAudio,
  SubtitleCue,
  VideoScene,
  VideoScript,
} from './video.types';

const execFileAsync = promisify(execFile);

const MAX_BUFFER = 10 * 1024 * 1024;
const TTS_ATTEMPTS = 3;

/** 单条字幕最大字数（参考 Netflix 中文规范：每行不超过 16 字） */
const MAX_CUE_CHARS = 16;

/** 单条字幕最短展示时长（秒），不足时向相邻字幕借时，避免闪烁 */
const MIN_CUE_SECONDS = 1;

/** 碎片字幕字数下限：低于该值的切点降级，避免切出 1~2 字的碎条 */
const MIN_SEGMENT_CHARS = 4;

/** 中文成人字幕阅读速度上限（字/秒），参考 Netflix 中文规范 */
const MAX_CPS = 11;

/** 闭合标点：不能出现在字幕开头 */
const CLOSING_PUNCT_CHARS = new Set(['！', '？', '…', '!', '?']);

/** 开引号/括号：其后不宜立即断行 */
const OPENING_CHARS = new Set(['“', '‘', '（', '(', '《', '【', '「', '『']);

/** 虚词：吊在字幕末尾或作为开头都会割裂语义，断点时降级 */
const END_BAD_CHARS = new Set([
  ...'的地得了着过和与及或而且把被将就也都还又更很最以对从向之',
]);
const START_BAD_CHARS = new Set([
  ...'的地得了着过和与及或把被将就也都还又更很最以对从向之',
]);

/** 中文数字：数字内部不拆分 */
const CN_NUMERAL_CHARS = new Set([...'零一二三四五六七八九十百千万亿两']);

/** 数字后的单位：数字与单位不拆分 */
const UNIT_CHARS = new Set([...'年月日号点分秒个次倍元块岁米克度%％万亿']);

/** 连词：在这些词之前断行更自然 */
const CONJUNCTION_HEADS = [
  '但是',
  '不过',
  '所以',
  '因为',
  '然后',
  '而且',
  '或者',
  '如果',
  '虽然',
  '因此',
  '同时',
  '另外',
  '而是',
  '并且',
  '以及',
];

/** 句末标点：在此断句；展示时仅保留 ？!…，句号分号不上屏 */
const SENTENCE_END_CHARS = new Set([
  '。',
  '！',
  '？',
  '；',
  '!',
  '?',
  ';',
  '…',
]);

/** 停顿标点：不上屏，转为一个空格，并作为句内平衡切分的候选点 */
const PAUSE_CHARS = new Set(['，', '、', '：', ',', ':']);

/** 计时切分用的字幕片段 */
interface CueSegment {
  /** 展示文本（不含句读标点） */
  text: string;
  /** 计时权重：字数 + 句末停顿加成 */
  weight: number;
}

/** 一条字幕的时间边界 */
interface CueTiming {
  start: number;
  end: number;
}

/** edge-tts WordBoundary 词级时间戳（秒） */
interface WordTiming {
  start: number;
  end: number;
  text: string;
}

type TtsProvider = 'kokoro' | 'edge_tts';

/** Kokoro 本地 TTS 运行参数 */
interface KokoroTtsOptions {
  /** 依赖目录（kokoro / misaki / torch 等），通过 PYTHONPATH 注入 */
  depsPath: string;
  /** Kokoro 模型目录（config.json、kokoro-v1_1-zh.pth、voices/*.pt） */
  modelDir: string;
  device: string;
  speed: number;
}

/** 调试用：单场景 AI 字幕切分与校验结果 */
export interface SubtitleSegmentDebug {
  sceneId: string;
  narration: string;
  /** LLM 原始切分（可能为空） */
  aiSegments: string[];
  /** AI 切分是否通过校验 */
  usedAi: boolean;
  /** 最终采用的切片（AI 通过为 AI 结果，否则为规则兜底） */
  segments: string[];
}

/**
 * 通过 edge_tts Python API 合成音频并采集 WordBoundary 词级时间戳。
 * 替代 CLI 方式，词级时间戳用于字幕精细对齐；
 * 采集失败时由 TS 侧回退比例分配，不影响配音本身。
 */
const EDGE_TTS_SCRIPT = `
import asyncio, json, sys
import edge_tts

async def main():
    text_path, media_path, voice, rate, words_path = sys.argv[1:6]
    with open(text_path, encoding="utf-8") as f:
        text = f.read()
    words = []
    communicate = edge_tts.Communicate(text, voice, rate=rate, boundary="WordBoundary")
    with open(media_path, "wb") as media:
        async for chunk in communicate.stream():
            if chunk["type"] == "audio":
                media.write(chunk["data"])
            elif chunk["type"] == "WordBoundary":
                words.append({
                    "start": chunk["offset"] / 1e7,
                    "end": (chunk["offset"] + chunk["duration"]) / 1e7,
                    "text": chunk["text"],
                })
    with open(words_path, "w", encoding="utf-8") as f:
        json.dump(words, f, ensure_ascii=False)

asyncio.run(main())
`;

/**
 * 通过本地 Kokoro-82M-v1.1-zh 合成中文配音（支持中英混读）。
 * Kokoro 不提供词级时间戳，字幕由 TS 侧按比例分配；
 * 生成后仅裁掉首尾静音，输出统一为 24kHz 单声道 mp3。
 */
const KOKORO_TTS_SCRIPT = `
import os, sys, subprocess, warnings
warnings.filterwarnings("ignore")
import numpy as np
import soundfile as sf

def main():
    text_path, media_path, voice, speed, model_dir, device = sys.argv[1:7]
    config_path = os.path.join(model_dir, "config.json")
    model_path = os.path.join(model_dir, "kokoro-v1_1-zh.pth")
    voice_path = voice if voice.endswith(".pt") else os.path.join(model_dir, "voices", f"{voice}.pt")
    if not os.path.isfile(voice_path):
        raise RuntimeError(f"Kokoro 音色文件不存在: {voice_path}")
    if not os.path.isfile(config_path) or not os.path.isfile(model_path):
        raise RuntimeError(f"Kokoro 模型文件缺失: {model_dir}")
    with open(text_path, encoding="utf-8") as f:
        text = f.read().strip()
    if not text:
        raise RuntimeError("配音文本为空")

    from kokoro import KModel, KPipeline
    repo_id = "hexgrad/Kokoro-82M-v1.1-zh"
    en_pipe = KPipeline(lang_code="a", repo_id=repo_id, model=False)
    def en_callable(value):
        result = next(en_pipe(value), None)
        return result.phonemes if result is not None else ""
    model = KModel(config=config_path, model=model_path).eval()
    pipe = KPipeline(
        lang_code="z",
        repo_id=repo_id,
        model=model,
        device=device,
        en_callable=en_callable,
    )
    chunks = []
    for _gs, _ps, audio in pipe(text, voice=voice_path, speed=float(speed)):
        chunks.append(audio.numpy() if hasattr(audio, "numpy") else audio)
    if not chunks:
        raise RuntimeError("Kokoro 未返回音频")
    wav = np.concatenate(chunks).astype(np.float32)

    # 仅裁掉首尾静音，避免场景开头出现数百毫秒空白；保留 50ms 缓冲
    frame = 240
    hop = 240
    levels = np.array([
        float(np.sqrt(np.mean(wav[i:i + frame] ** 2) + 1e-12))
        for i in range(0, max(1, len(wav) - frame + 1), hop)
    ])
    active = np.where(20 * np.log10(levels + 1e-12) > -45)[0]
    if len(active):
        start = max(0, int(active[0]) * hop - int(0.05 * 24000))
        end = min(len(wav), int(active[-1]) * hop + frame + int(0.05 * 24000))
        wav = wav[start:end]

    wav_path = media_path + ".kokoro.wav"
    sf.write(wav_path, wav, 24000)
    try:
        subprocess.run(
            [
                "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
                "-i", wav_path, "-ar", "24000", "-ac", "1", "-b:a", "128k",
                media_path,
            ],
            check=True,
        )
    finally:
        if os.path.exists(wav_path):
            os.remove(wav_path)

if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(str(exc), file=sys.stderr)
        sys.exit(1)
`;

@Injectable()
export class VideoAudioService {
  private readonly logger = new Logger(VideoAudioService.name);

  /** 本服务所有 LLM 调用使用的模型，由 pipeline 在流程开始时设置 */
  modelType: 'flash' | 'pro' = 'flash';

  /** 是否开启 LLM thinking 模式，由 pipeline 在流程开始时设置，默认关闭 */
  thinking = false;

  constructor(
    private readonly configService: ConfigService,
    private readonly deepSeekService: DeepSeekService,
  ) {}

  /**
   * P3：并发调用 edge-tts 生成配音，再串行汇总时长与字幕，写出全局 subtitles.srt。
   * 字幕不依赖 edge-tts 的 SRT 输出，保证每个场景必有字幕且文本与播讲稿一致。
   */
  async synthesize(
    script: VideoScript,
    workdir: string,
  ): Promise<SceneAudio[]> {
    const audioDir = path.join(workdir, 'audio');
    fs.mkdirSync(audioDir, { recursive: true });

    const provider = this.resolveTtsProvider();
    const python =
      (provider === 'kokoro'
        ? this.configService.get<string>('video.kokoroPython')
        : this.configService.get<string>('video.python')) || 'python';
    const voice =
      this.configService.get<string>('video.voice') ||
      (provider === 'kokoro' ? 'zf_044' : 'zh-CN-XiaoxiaoNeural');
    const fallbackVoice =
      this.configService.get<string>('video.fallbackVoice') ||
      (provider === 'kokoro' ? 'zf_001' : 'zh-CN-XiaoyiNeural');
    const rate = this.configService.get<string>('video.rate') || '+0%';
    const concurrency =
      this.configService.get<number>('video.concurrency') || 4;
    // 尾停留时长（VIDEO_SUBTITLE_TAIL_MS，默认 150ms）：句间停顿时旧字幕额外停留的时长
    const cueTailSeconds =
      (this.configService.get<number>('video.subtitleTailMs') || 150) / 1000;
    const kokoro: KokoroTtsOptions = {
      depsPath: this.configService.get<string>('video.kokoroDepsPath') || '',
      modelDir: this.configService.get<string>('video.kokoroModelDir') || '',
      device: this.configService.get<string>('video.kokoroDevice') || 'cpu',
      speed: this.configService.get<number>('video.kokoroSpeed') || 1,
    };
    if (provider === 'kokoro') {
      if (!kokoro.modelDir || !fs.existsSync(kokoro.modelDir)) {
        throw new Error(
          `Kokoro 模型目录不存在：${kokoro.modelDir}，请检查 VIDEO_KOKORO_MODEL_DIR`,
        );
      }
      if (!kokoro.depsPath || !fs.existsSync(kokoro.depsPath)) {
        this.logger.warn(
          `Kokoro 依赖目录不存在：${kokoro.depsPath}，将尝试使用 Python 默认环境`,
        );
      }
    }

    const total = script.scenes.length;
    const stageStart = Date.now();

    // AI 字幕切分与配音并发执行，互不阻塞
    const segmentationPromise = this.segmentNarrations(script.scenes).catch(
      (error) => {
        this.logger.warn(
          `AI 字幕切分失败，回退规则切分: ${this.errorMessage(error)}`,
        );
        return null;
      },
    );

    // 并发合成：TTS 是独立 python 进程，可安全并行
    this.logger.log(
      `开始配音：${total} 个场景，提供方 ${provider}，主音色 ${voice}，并发数 ${Math.min(concurrency, total)}`,
    );
    if (provider === 'kokoro') {
      this.logger.log(
        'Kokoro 不提供词级时间戳，字幕将按场景时长比例分配',
      );
    }
    let done = 0;
    await this.runPool(script.scenes, concurrency, async (scene) => {
      const mediaPath = path.join(audioDir, `${scene.id}.mp3`);
      this.logger.log(
        `[配音] 开始 ${scene.id}（${scene.narration.length} 字）`,
      );
      await this.speak(
        scene.narration,
        mediaPath,
        provider,
        python,
        voice,
        fallbackVoice,
        rate,
        kokoro,
      );
      done++;
      this.logProgress(`配音 ${done}/${total}`, `${scene.id} 完成`, stageStart);
    });

    // 串行汇总：ffprobe 很快，且字幕 offset 需要按场景顺序累加
    const llmSegments = await segmentationPromise;
    const audios: SceneAudio[] = [];
    const globalCues: SubtitleCue[] = [];
    let offset = 0;
    for (const scene of script.scenes) {
      const mediaPath = path.join(audioDir, `${scene.id}.mp3`);
      const duration = await probeDuration(mediaPath);
      const words =
        provider === 'edge_tts'
          ? this.readWordTimeline(
              `${mediaPath}.words.json`,
              scene.narration,
            )
          : null;
      if (!words && provider === 'edge_tts') {
        this.logger.warn(
          `场景 ${scene.id} 词级时间戳缺失或校验未通过，字幕回退比例分配`,
        );
      }

      const _segments = this.pickSegments(scene, llmSegments);

      const segments = words
        ? this.alignSegmentsToWords(_segments, words, scene.id)
        : _segments;

      const cues = this.buildCues(segments, duration, words, cueTailSeconds);
      const maxCps = cues.length
        ? Math.max(...cues.map((cue) => this.cueCps(cue)))
        : 0;
      this.logger.log(
        `场景 ${scene.id} 生成 ${cues.length} 条字幕（${
          words ? '词级对齐' : '比例分配'
        }，峰值 ${maxCps.toFixed(1)} 字/秒）`,
      );
      if (maxCps > MAX_CPS) {
        const fast = cues.filter((cue) => this.cueCps(cue) > MAX_CPS);
        this.logger.warn(
          `场景 ${scene.id} 有 ${fast.length} 条字幕超过 ${MAX_CPS} 字/秒：${fast
            .map((cue) => `${this.cueCps(cue).toFixed(1)}字/秒「${cue.text}」`)
            .join('、')}`,
        );
      }

      for (const cue of cues) {
        globalCues.push({
          start: cue.start + offset,
          end: cue.end + offset,
          text: cue.text,
        });
      }

      // 逐场景字幕文件：烧录时按片段本地时间轴使用，避免全局时间轴累积漂移
      const subtitlePath = `audio/${scene.id}.srt`;
      fs.writeFileSync(
        path.join(workdir, subtitlePath),
        this.formatSrt(cues),
        'utf-8',
      );

      audios.push({
        sceneId: scene.id,
        audioPath: mediaPath,
        subtitlePath,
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
    // 纯文本副本：一行一条字幕，便于与 SRT 并排比对文本与切分
    fs.writeFileSync(
      path.join(workdir, SUBTITLE_TEXT_FILE_NAME),
      this.formatCueText(globalCues),
      'utf-8',
    );
    this.logger.log(
      `配音完成：${audios.length}/${total} 个场景，耗时 ${this.elapsed(stageStart)}`,
    );

    return audios;
  }

  /** 固定并发数的任务池，按序领取任务直到全部完成 */
  private async runPool<T>(
    items: T[],
    limit: number,
    task: (item: T, index: number) => Promise<void>,
  ): Promise<void> {
    let cursor = 0;
    const size = Math.max(1, Math.min(limit, items.length));
    const workers = Array.from({ length: size }, async () => {
      while (cursor < items.length) {
        const index = cursor++;
        await task(items[index], index);
      }
    });
    await Promise.all(workers);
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

  private resolveTtsProvider(): TtsProvider {
    const raw = (
      this.configService.get<string>('video.ttsProvider') || 'kokoro'
    )
      .trim()
      .toLowerCase();
    if (raw === 'kokoro') {
      return 'kokoro';
    }
    if (raw === 'edge_tts' || raw === 'edge-tts' || raw === 'edge') {
      return 'edge_tts';
    }
    throw new Error(
      `不支持的配音提供方 "${raw}"，可选值：kokoro / edge_tts`,
    );
  }

  private async speak(
    text: string,
    mediaPath: string,
    provider: TtsProvider,
    python: string,
    voice: string,
    fallbackVoice: string,
    rate: string,
    kokoro: KokoroTtsOptions,
  ): Promise<void> {
    const textPath = `${mediaPath}.txt`;
    const wordsPath = `${mediaPath}.words.json`;
    fs.writeFileSync(textPath, text, 'utf-8');
    if (provider === 'kokoro') {
      // 切换提供方时清理旧 edge-tts 词级时间戳，避免误用旧时间轴
      fs.rmSync(wordsPath, { force: true });
    }

    try {
      await this.speakWithRetry(
        provider,
        python,
        textPath,
        mediaPath,
        wordsPath,
        voice,
        rate,
        kokoro,
      );
    } catch (error) {
      this.logger.warn(
        `主音色 ${voice} 合成失败，改用备选音色 ${fallbackVoice}: ${this.errorMessage(error)}`,
      );
      await this.speakWithRetry(
        provider,
        python,
        textPath,
        mediaPath,
        wordsPath,
        fallbackVoice,
        rate,
        kokoro,
      );
    }
  }

  private async speakWithRetry(
    provider: TtsProvider,
    python: string,
    textPath: string,
    mediaPath: string,
    wordsPath: string,
    voice: string,
    rate: string,
    kokoro: KokoroTtsOptions,
  ): Promise<void> {
    const providerLabel = provider === 'kokoro' ? 'Kokoro' : 'edge-tts';
    const args =
      provider === 'kokoro'
        ? [
            '-c',
            KOKORO_TTS_SCRIPT,
            textPath,
            mediaPath,
            voice,
            String(kokoro.speed),
            kokoro.modelDir,
            kokoro.device,
          ]
        : [
            '-c',
            EDGE_TTS_SCRIPT,
            textPath,
            mediaPath,
            voice,
            rate,
            wordsPath,
          ];
    const execOptions: {
      timeout: number;
      maxBuffer: number;
      env?: NodeJS.ProcessEnv;
    } = {
      timeout: provider === 'kokoro' ? 300_000 : 120_000,
      maxBuffer: MAX_BUFFER,
    };
    if (provider === 'kokoro') {
      const env: NodeJS.ProcessEnv = {
        ...process.env,
        PYTHONIOENCODING: 'utf-8',
      };
      if (kokoro.depsPath && fs.existsSync(kokoro.depsPath)) {
        env.PYTHONPATH = env.PYTHONPATH
          ? `${kokoro.depsPath}${path.delimiter}${env.PYTHONPATH}`
          : kokoro.depsPath;
      }
      execOptions.env = env;
    }

    let lastError: unknown;
    for (let attempt = 1; attempt <= TTS_ATTEMPTS; attempt++) {
      try {
        await execFileAsync(python, args, execOptions);
        return;
      } catch (error) {
        lastError = error;
        this.logger.warn(
          `${providerLabel} 第 ${attempt}/${TTS_ATTEMPTS} 次失败: ${this.errorMessage(error)}`,
        );
        if (attempt < TTS_ATTEMPTS) {
          await this.sleep(2000 * attempt);
        }
      }
    }

    throw new Error(
      `${providerLabel} 合成失败: ${this.errorMessage(lastError)}`,
    );
  }

  /**
   * 把切分好的字幕片段对齐到音频时间轴：
   * - 有词级时间戳（WordBoundary）时逐字对齐；
   * - 句内词间隙很小，延长到下一条开始保持连续；句间停顿较长时，
   *   旧字幕只停留 tailSeconds 就切换，避免挂到下一句开口才消失；
   * - 缺失或校验失败时回退比例分配（字数加权 + 句末停顿加成 + 最短展示时长）。
   */
  private buildCues(
    segments: CueSegment[],
    duration: number,
    words: WordTiming[] | null,
    tailSeconds: number,
  ): SubtitleCue[] {
    if (!segments.length || duration <= 0) {
      return [];
    }

    const timings = words
      ? this.wordAlignedTimings(segments, duration, words)
      : this.proportionalTimings(segments, duration);

    const cues: SubtitleCue[] = [];
    timings.forEach((timing, index) => {
      const next = timings[index + 1];
      const tailEnd = Math.min(duration, timing.end + tailSeconds);
      const end = next ? Math.min(next.start, tailEnd) : tailEnd;
      if (end > timing.start) {
        cues.push({ start: timing.start, end, text: segments[index].text });
      }
    });

    return cues;
  }

  /** 词级对齐：按"去标点后逐字符对应"把每个片段映射到 WordBoundary 时间戳 */
  private wordAlignedTimings(
    segments: CueSegment[],
    duration: number,
    words: WordTiming[],
  ): CueTiming[] {
    // 每个规范化字符所属的词序号（词文本可能带标点，先剥掉）
    const charWordIndex: number[] = [];
    words.forEach((word, index) => {
      const charCount = [...this.stripNonWord(word.text)].length;
      for (let i = 0; i < charCount; i++) {
        charWordIndex.push(index);
      }
    });

    const timings: CueTiming[] = [];
    let cursor = 0;
    for (const seg of segments) {
      const segChars = [...this.stripNonWord(seg.text)].length;
      if (!segChars) {
        continue;
      }
      const firstWord =
        words[charWordIndex[Math.min(cursor, charWordIndex.length - 1)]];
      const lastPos = Math.min(cursor + segChars, charWordIndex.length) - 1;
      const lastWord = words[charWordIndex[lastPos]] ?? firstWord;
      timings.push({
        start: this.clampTime(firstWord.start, duration),
        end: this.clampTime(lastWord.end, duration),
      });
      cursor += segChars;
    }
    return timings;
  }

  /** 比例分配兜底：按权重分配时长，末条对齐音频结尾 */
  private proportionalTimings(
    segments: CueSegment[],
    duration: number,
  ): CueTiming[] {
    const durations = this.allocateDurations(
      segments.map((seg) => seg.weight),
      duration,
    );
    const timings: CueTiming[] = [];
    let cursor = 0;
    durations.forEach((d) => {
      const end = Math.min(duration, cursor + d);
      timings.push({ start: cursor, end });
      cursor = end;
    });
    return timings;
  }

  private clampTime(value: number, duration: number): number {
    return Math.min(Math.max(value, 0), duration);
  }

  /** 只保留文字与数字，用于字幕/词序列的逐字比对 */
  private stripNonWord(value: string): string {
    return value.replace(/[^\p{L}\p{N}]/gu, '');
  }

  /**
   * 读取并校验词级时间戳：词序列去标点后必须与原文一致，
   * 否则返回 null 走比例分配兜底。
   */
  private readWordTimeline(
    wordsPath: string,
    narration: string,
  ): WordTiming[] | null {
    if (!fs.existsSync(wordsPath)) {
      return null;
    }
    try {
      const words = JSON.parse(fs.readFileSync(wordsPath, 'utf-8')) as {
        start?: unknown;
        end?: unknown;
        text?: unknown;
      }[];
      if (
        !Array.isArray(words) ||
        !words.length ||
        words.some(
          (word) =>
            typeof word.start !== 'number' ||
            typeof word.end !== 'number' ||
            typeof word.text !== 'string',
        )
      ) {
        return null;
      }
      if (
        // eslint-disable-next-line @typescript-eslint/no-base-to-string
        this.stripNonWord(words.map((word) => word.text).join('')) !==
        this.stripNonWord(narration)
      ) {
        return null;
      }
      return words as WordTiming[];
    } catch {
      return null;
    }
  }

  /**
   * 用 WordBoundary 的权威分词修正片段边界：
   * 若某片段边界落在词中间（AI 切分或规则兜底都可能发生），
   * 把该词整体归并到前一条字幕，保证字幕翻页永不拆词。
   */
  private alignSegmentsToWords(
    segments: CueSegment[],
    words: WordTiming[],
    sceneId: string,
  ): CueSegment[] {
    const text = segments.map((seg) => seg.text).join('');

    // 规范化字符序列 + 每个字符后紧跟的标点/空格（用于重建片段文本）
    const chars: string[] = [];
    const after: string[] = [];
    let pending = '';
    for (const ch of [...text]) {
      if (/[\p{L}\p{N}]/u.test(ch)) {
        chars.push(ch);
        after.push(pending);
        pending = '';
      } else {
        pending += ch;
      }
    }
    if (chars.length) {
      after[after.length - 1] += pending;
    }

    // 每个规范化字符所属的词序号
    const charWordIndex: number[] = [];
    words.forEach((word, index) => {
      const count = [...this.stripNonWord(word.text)].length;
      for (let i = 0; i < count; i++) {
        charWordIndex.push(index);
      }
    });

    // 边界吸附：落在词中间的边界向前推进到该词结束（整词归并到前一条）
    const boundaries: number[] = [0];
    let cursor = 0;
    let fixed = 0;
    for (const seg of segments) {
      cursor += [...this.stripNonWord(seg.text)].length;
      const raw = Math.min(cursor, chars.length);
      let p = raw;
      while (
        p > 0 &&
        p < chars.length &&
        charWordIndex[p] === charWordIndex[p - 1]
      ) {
        p++;
      }
      if (p !== raw && raw > 0 && raw < chars.length) {
        fixed++;
      }
      boundaries.push(p);
    }

    // 吸附后可能出现重复边界（片段被并空），去重并保持递增
    const adjusted = boundaries.filter(
      (b, i) => i === 0 || (b > boundaries[i - 1] && b <= chars.length),
    );
    if (fixed > 0) {
      this.logger.log(`场景 ${sceneId} 修正 ${fixed} 处词语断开的字幕边界`);
    }

    const result: CueSegment[] = [];
    for (let i = 0; i < adjusted.length - 1; i++) {
      const start = adjusted[i];
      const end = adjusted[i + 1];
      if (end <= start) {
        continue;
      }
      const segText = (
        chars.slice(start, end).join('') + (after[end - 1] ?? '')
      ).trim();
      if (!segText) {
        continue;
      }
      result.push({
        text: segText,
        weight: this.segmentWeight(segText, /[!?…]$/.test(segText)),
      });
    }
    return result;
  }

  /** 优先使用 AI 切分结果，校验不通过或缺失时回退规则切分 */
  private pickSegments(
    scene: VideoScene,
    llmSegments: Map<string, string[]> | null,
  ): CueSegment[] {
    const raw = llmSegments?.get(scene.id);
    const aiSegments = this.validateSegments(raw, scene.narration, scene.id);
    if (aiSegments) {
      this.logger.log(`场景 ${scene.id} 采用 AI 字幕 ${aiSegments.length} 条`);
      return aiSegments;
    }
    if (raw) {
      const fallback = this.splitNarration(scene.narration);
      this.logger.warn(
        `场景 ${scene.id} AI 字幕切分校验未通过，回退规则切分（AI ${raw.length} 条 → 规则 ${fallback.length} 条）`,
      );
      return fallback;
    }
    return this.splitNarration(scene.narration);
  }

  /**
   * 调试用：只执行 AI 字幕切分与校验，不合成音频。
   * 输出每个场景的 AI 原始切片、校验结论与最终切片，便于定位“切分校验未通过”。
   */
  async debugSubtitleSegmentation(
    scenes: VideoScene[],
  ): Promise<SubtitleSegmentDebug[]> {
    let llmSegments: Map<string, string[]> | null = null;
    try {
      llmSegments = await this.segmentNarrations(scenes);
    } catch (error) {
      this.logger.error(`AI 字幕切分失败：${this.errorMessage(error)}`);
    }

    return scenes.map((scene) => {
      const raw = llmSegments?.get(scene.id);
      if (!raw) {
        this.logger.warn(`场景 ${scene.id} 未从 LLM 返回切分结果`);
      }
      const aiSegments = this.validateSegments(raw, scene.narration, scene.id);
      const segments = aiSegments ?? this.splitNarration(scene.narration);
      return {
        sceneId: scene.id,
        narration: scene.narration,
        aiSegments: raw ?? [],
        usedAi: !!aiSegments,
        segments: segments.map((seg) => seg.text),
      };
    });
  }

  /**
   * 一次性把所有场景的 narration 交给 LLM 切分字幕。
   * 返回 场景id -> 字幕数组；失败由调用方捕获并回退规则切分。
   */
  private async segmentNarrations(
    scenes: VideoScene[],
  ): Promise<Map<string, string[]>> {
    this.logger.log(`开始 AI 字幕切分：${scenes.length} 个场景`);
    const payload = scenes.map((scene) => ({
      id: scene.id,
      narration: scene.narration,
    }));
    const resp = await this.deepSeekService.chatWithSystem({
      system: '你是严谨的中文视频字幕编辑，只输出合法 JSON。',
      message: `${VIDEO_SUBTITLE_SEGMENT_PROMPT}${JSON.stringify(payload)}`,
      type: this.modelType,
      thinking: this.thinking ? { type: 'enabled' } : undefined,
      label: 'AI 字幕切分',
    });

    const cleaned = resp
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start === -1 || end <= start) {
      throw new Error(
        `LLM 返回内容中未找到 JSON 对象，原始返回：${this.preview(resp)}`,
      );
    }
    let parsed: { segments?: Record<string, unknown> };
    try {
      parsed = JSON.parse(cleaned.slice(start, end + 1)) as {
        segments?: Record<string, unknown>;
      };
    } catch (error) {
      throw new Error(
        `LLM 返回 JSON 解析失败：${this.errorMessage(error)}，内容：${this.preview(cleaned)}`,
      );
    }
    if (!parsed?.segments || typeof parsed.segments !== 'object') {
      throw new Error(
        `LLM 返回 JSON 缺少 segments，内容：${this.preview(cleaned)}`,
      );
    }

    const map = new Map<string, string[]>();
    for (const [id, value] of Object.entries(parsed.segments)) {
      if (Array.isArray(value)) {
        map.set(
          id,
          value.map((item) => String(item)),
        );
      } else {
        this.logger.warn(`场景 ${id} AI 切分结果不是数组，已忽略`);
      }
    }
    const missing = scenes.filter((scene) => !map.has(scene.id));
    if (missing.length) {
      this.logger.warn(
        `AI 字幕切分缺少 ${missing.length} 个场景：${missing
          .map((scene) => scene.id)
          .join('、')}`,
      );
    }
    this.logger.log(
      `AI 字幕切分完成：命中 ${map.size}/${scenes.length} 个场景`,
    );
    return map;
  }

  /**
   * 校验 AI 切分结果：
   * - 先按展示规范清理标点（逗号句号不上屏，仅保留 ？！…）；
   * - 单条超过 MAX_CUE_CHARS 时按语义边界拆分修复，避免整场回退；
   * - 合并 1~2 字碎片，避免字幕闪帧；
   * - 去掉标点与空白后必须与原文完全一致，防止 LLM 改写/遗漏。
   * 校验不通过时打印具体原因，便于定位“AI 字幕切分校验未通过”。
   */
  private validateSegments(
    raw: string[] | undefined,
    narration: string,
    sceneId = '?',
  ): CueSegment[] | null {
    if (!raw?.length) {
      return null;
    }
    const sanitized = raw
      .map((item) => this.toDisplayText(item))
      .filter((item) => item.length > 0);
    if (!sanitized.length) {
      this.logger.warn(`场景 ${sceneId} AI 切分结果全为空`);
      return null;
    }
    if (
      raw.join('').replace(/\s+/g, '') !==
      sanitized.join('').replace(/\s+/g, '')
    ) {
      this.logger.log(`场景 ${sceneId} AI 切片含不上屏标点，已按规范清理`);
    }

    // 超长切片按语义边界拆分修复，保留 AI 的其余断句
    const overflow = sanitized.filter((seg) => [...seg].length > MAX_CUE_CHARS);
    let segments = sanitized;
    if (overflow.length) {
      segments = sanitized.flatMap((seg) =>
        [...seg].length > MAX_CUE_CHARS ? this.splitByLength(seg) : [seg],
      );
      this.logger.warn(
        `场景 ${sceneId} AI 切分有 ${overflow.length} 条超过 ${MAX_CUE_CHARS} 字，已按语义边界拆分：${overflow
          .map((seg) => `${[...seg].length}字「${seg}」`)
          .join('、')}`,
      );
    }
    segments = this.mergeShortSegments(segments);
    segments = this.rebalanceLatinRuns(segments);

    const stillTooLong = segments.filter(
      (seg) => [...seg].length > MAX_CUE_CHARS,
    );
    if (stillTooLong.length) {
      this.logger.warn(
        `场景 ${sceneId} AI 切分仍有 ${stillTooLong.length} 条超过 ${MAX_CUE_CHARS} 字且无法拆分，回退规则切分`,
      );
      return null;
    }
    const badStart = segments.filter((seg) =>
      CLOSING_PUNCT_CHARS.has([...seg][0]),
    );
    if (badStart.length) {
      this.logger.warn(
        `场景 ${sceneId} AI 切分有 ${badStart.length} 条以标点开头：${badStart
          .map((seg) => `「${seg}」`)
          .join('、')}`,
      );
      return null;
    }

    const strip = (value: string) => value.replace(/[^\p{L}\p{N}]/gu, '');
    const expected = strip(narration);
    const actual = strip(segments.join(''));
    if (actual !== expected) {
      this.logger.warn(
        `场景 ${sceneId} AI 切分文本与原文不一致：${this.describeTextDiff(
          expected,
          actual,
        )}；AI 切片：${segments.join(' | ')}`,
      );
      return null;
    }

    const dangling = segments.filter((seg) => {
      const chars = [...seg];
      return END_BAD_CHARS.has(chars[chars.length - 1]);
    });
    if (dangling.length) {
      this.logger.warn(
        `场景 ${sceneId} AI 切分有 ${dangling.length} 条以虚词结尾（可读性欠佳）：${dangling
          .map((seg) => `「${seg}」`)
          .join('、')}`,
      );
    }

    return segments.map((seg) => ({
      text: seg,
      weight: this.segmentWeight(seg, /[!?…]$/.test(seg)),
    }));
  }

  /** 合并 1~2 字的碎片切片，避免字幕一闪而过（不改变文本内容） */
  private mergeShortSegments(segments: string[]): string[] {
    const out: string[] = [];
    for (const seg of segments) {
      const prev = out[out.length - 1];
      if (prev && [...seg].length <= 2) {
        const merged = this.joinSegments(prev, seg);
        if ([...merged].length <= MAX_CUE_CHARS) {
          out[out.length - 1] = merged;
          continue;
        }
      }
      out.push(seg);
    }

    if (out.length > 1 && [...out[0]].length <= 2) {
      const merged = this.joinSegments(out[0], out[1]);
      if ([...merged].length <= MAX_CUE_CHARS) {
        out.splice(0, 2, merged);
      }
    }
    return out;
  }

  /** 拼接两条切片：英文/数字相邻时补空格，避免 "Gemini4" 粘连 */
  private joinSegments(a: string, b: string): string {
    if (/[A-Za-z0-9.\-+]$/.test(a) && /^[A-Za-z0-9]/.test(b)) {
      return `${a} ${b}`;
    }
    return a + b;
  }

  /**
   * 修正把英文名拆到两条字幕的情况：
   * 上一条以英文/数字词结尾、下一条以英文/数字词开头时，
   * 尝试把该词移到下一条开头（保持每条不超过 MAX_CUE_CHARS）。
   */
  private rebalanceLatinRuns(segments: string[]): string[] {
    const result = [...segments];
    for (let i = 0; i < result.length - 1; i++) {
      const prev = result[i];
      const next = result[i + 1];
      if (!/^[A-Za-z0-9]/.test(next)) {
        continue;
      }
      const match = prev.match(/([A-Za-z0-9][A-Za-z0-9.\-+]*)\s*$/);
      if (!match) {
        continue;
      }
      const movedPrev = prev.slice(0, prev.length - match[0].length).trim();
      if (!movedPrev) {
        continue;
      }
      const movedNext = this.joinSegments(match[1], next);
      if ([...movedNext].length <= MAX_CUE_CHARS) {
        result[i] = movedPrev;
        result[i + 1] = movedNext;
      }
    }
    return result;
  }

  /** 单条字幕阅读速度（字/秒） */
  private cueCps(cue: SubtitleCue): number {
    return [...cue.text].length / Math.max(cue.end - cue.start, 0.01);
  }

  /** 生成文本差异摘要：首个差异位置及前后上下文，便于定位 LLM 改写或漏字 */
  private describeTextDiff(expected: string, actual: string): string {
    const a = [...expected];
    const b = [...actual];
    let index = 0;
    while (index < a.length && index < b.length && a[index] === b[index]) {
      index++;
    }
    const context = (chars: string[]) =>
      chars.slice(Math.max(0, index - 6), index + 6).join('');
    return `第 ${index + 1} 字起不一致（原文 ${
      a.length
    } 字 / AI ${b.length} 字），原文「${context(a)}」vs AI「${context(b)}」`;
  }

  /** 日志用：把可能很长的模型返回压缩成单行预览 */
  private preview(text: string, limit = 300): string {
    const oneLine = text.replace(/\s+/g, ' ').trim();
    return oneLine.length > limit ? `${oneLine.slice(0, limit)}...` : oneLine;
  }

  /**
   * 片段计时权重：
   * - 英文/数字朗读速度约为中文的一半，按半权重计；
   * - 句末（保留的 ？！…）加停顿权重。
   */
  private segmentWeight(text: string, ended: boolean): number {
    let weight = 0;
    for (const ch of text) {
      weight += /[A-Za-z0-9]/.test(ch) ? 0.5 : 1;
    }
    return weight + (ended ? 2 : 0);
  }

  /** 按句末标点断句，再对超长句做平衡切分，返回不含句读标点的片段（规则兜底） */
  private splitNarration(text: string): CueSegment[] {
    const normalized = text.replace(/\s+/g, ' ').trim();
    if (!normalized) {
      return [];
    }

    // 1. 在句末标点处断句（连续省略号合并为一个结尾）
    const chars = [...normalized];
    const sentences: string[] = [];
    let current = '';
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      if (SENTENCE_END_CHARS.has(ch)) {
        if (ch === '…') {
          while (chars[i + 1] === '…') {
            i++;
          }
        }
        sentences.push(current + ch);
        current = '';
      } else {
        current += ch;
      }
    }
    if (current.trim()) {
      sentences.push(current);
    }

    // 2. 每句转展示文本；超长句在停顿点/词边界做平衡切分
    const segments: CueSegment[] = [];
    for (const sentence of sentences) {
      const display = this.toDisplayText(sentence);
      if (!display) {
        continue;
      }
      const ended = SENTENCE_END_CHARS.has(sentence.slice(-1));
      const pieces = this.splitByLength(display);
      pieces.forEach((piece, index) => {
        const trimmed = piece.trim();
        if (!trimmed) {
          return;
        }
        const weight = this.segmentWeight(
          trimmed,
          ended && index === pieces.length - 1,
        );
        segments.push({ text: trimmed, weight });
      });
    }

    return segments;
  }

  /** 展示文本：句号分号不上屏，停顿标点默认删除（仅两侧都是英文/数字时保留空格），保留 ？！… */
  private toDisplayText(sentence: string): string {
    const chars = [...sentence];
    let out = '';
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      if (SENTENCE_END_CHARS.has(ch)) {
        if (ch === '。' || ch === '；' || ch === ';') {
          continue;
        }
        out += ch;
      } else if (PAUSE_CHARS.has(ch)) {
        const prev = out.slice(-1);
        const next = chars[i + 1] ?? '';
        // 中文之间直接删标点；英文/数字短语之间需要空格分隔
        if (prev && next && this.isLatinJunction(prev, next)) {
          out += ' ';
        }
      } else {
        out += ch;
      }
    }
    return out.replace(/ {2,}/g, ' ').trim();
  }

  /** 超长片段按"最平衡"位置递归二分，优先在空格（原标点）处切，避免切断英文单词 */
  private splitByLength(text: string): string[] {
    if ([...text].length <= MAX_CUE_CHARS) {
      return [text];
    }
    const splitAt = this.pickSplitIndex(text);
    const left = text.slice(0, splitAt).trim();
    const right = text.slice(splitAt).trim();
    return [...this.splitByLength(left), ...this.splitByLength(right)];
  }

  /**
   * 选取切分点：按断点质量分级，同级取最平衡位置。
   * 优先级：句末标点后/中英边界 > 空格/连词前 > 普通词边界 > 虚词旁；
   * 禁则：拆英文单词或数字、拆中文数字与单位、标点出现在行首、开引号后断行。
   */
  private pickSplitIndex(text: string): number {
    const chars = [...text];
    const len = chars.length;
    const boundaries = this.wordBoundaries(text);
    let bestIndex = Math.floor(len / 2);
    let bestPriority = Infinity;
    let bestScore = Infinity;

    for (let i = 1; i < len; i++) {
      // 只在 ICU 分词给出的词边界上尝试断行，避免拆开中文词语
      if (!boundaries.has(i)) {
        continue;
      }
      const priority = this.breakPriority(chars, i);
      if (priority === null) {
        continue;
      }
      const score = Math.max(i, len - i);
      if (
        priority < bestPriority ||
        (priority === bestPriority && score < bestScore)
      ) {
        bestPriority = priority;
        bestScore = score;
        bestIndex = i;
      }
    }
    return bestIndex;
  }

  /**
   * 用 ICU 分词得到可断行位置（字符索引）。
   * 中文没有空格，借助 Intl.Segmenter 找到词语边界，避免在词中间断行；
   * 运行时不支持时退化为所有位置都允许断行。
   */
  private wordBoundaries(text: string): Set<number> {
    const len = [...text].length;
    const boundaries = new Set<number>([0, len]);
    try {
      const segmenter = new Intl.Segmenter('zh-CN', { granularity: 'word' });
      for (const part of segmenter.segment(text)) {
        boundaries.add(part.index);
      }
    } catch {
      for (let i = 1; i < len; i++) {
        boundaries.add(i);
      }
    }
    return boundaries;
  }

  /** 断点质量分级；返回 null 表示禁则位置，不允许在此断行 */
  private breakPriority(chars: string[], index: number): number | null {
    const len = chars.length;
    const prev = chars[index - 1];
    const cur = chars[index];

    // 禁则：拆开英文单词/数字
    if (this.isLatinJunction(prev, cur)) {
      return null;
    }
    // 禁则：闭合标点出现在下一行行首
    if (CLOSING_PUNCT_CHARS.has(cur)) {
      return null;
    }
    // 禁则：开引号/括号之后立即断行
    if (OPENING_CHARS.has(prev)) {
      return null;
    }
    // 禁则：拆开中文数字，或数字与单位/百分号
    if (
      CN_NUMERAL_CHARS.has(prev) &&
      (CN_NUMERAL_CHARS.has(cur) || UNIT_CHARS.has(cur))
    ) {
      return null;
    }
    if (/[0-9]/.test(prev) && (/[%％]/.test(cur) || UNIT_CHARS.has(cur))) {
      return null;
    }

    let priority: number;
    if (SENTENCE_END_CHARS.has(prev) || this.isScriptBoundary(chars, index)) {
      priority = 0;
    } else if (
      cur === ' ' ||
      prev === ' ' ||
      this.startsWithConjunction(chars, index)
    ) {
      priority = 1;
    } else {
      priority = 3;
    }

    // 虚词吊在行尾或作为行首会割裂语义
    if (END_BAD_CHARS.has(prev) || START_BAD_CHARS.has(cur)) {
      priority = 4;
    }
    // 任一侧不足 MIN_SEGMENT_CHARS 时降级，避免切出碎片
    if (Math.min(index, len - index) < MIN_SEGMENT_CHARS) {
      priority += 2;
    }
    return priority;
  }

  /** 切分点之后是否紧跟连词（在连词前断行更自然） */
  private startsWithConjunction(chars: string[], index: number): boolean {
    const rest = chars.slice(index, index + 2).join('');
    return CONJUNCTION_HEADS.some((word) => rest.startsWith(word));
  }

  /**
   * 切分点是否落在中英文内容交界处（允许中间隔空格）。
   * 例如 "有研究者让 Gemini 4 Neon" 在「让 / Gemini」之间切分，保住完整英文名。
   */
  private isScriptBoundary(chars: string[], index: number): boolean {
    let left = index - 1;
    while (left >= 0 && chars[left] === ' ') {
      left--;
    }
    let right = index;
    while (right < chars.length && chars[right] === ' ') {
      right++;
    }
    if (left < 0 || right >= chars.length) {
      return false;
    }
    return this.isCjkLatinJunction(chars[left], chars[right]);
  }

  private isLatinJunction(a: string, b: string): boolean {
    return /[A-Za-z0-9]/.test(a) && /[A-Za-z0-9]/.test(b);
  }

  /** 中英（含数字）交界处，作为优先切分点 */
  private isCjkLatinJunction(a: string, b: string): boolean {
    const cjk = /[\u4e00-\u9fff]/;
    const latin = /[A-Za-z0-9]/;
    return (cjk.test(a) && latin.test(b)) || (latin.test(a) && cjk.test(b));
  }

  /**
   * 按权重把总时长分配到各条字幕（最后一条对齐音频结尾消除累积误差），
   * 低于最短展示时长时向相邻字幕借时。
   * 注意：片段过多导致总需求超过音频时长时，按比例放宽最短时长，
   * 否则级联借时会把后续字幕的切换点系统性推后，出现字幕跟不上语音。
   */
  private allocateDurations(weights: number[], duration: number): number[] {
    const minDuration = Math.min(
      MIN_CUE_SECONDS,
      duration / Math.max(weights.length, 1),
    );
    const totalWeight = weights.reduce((sum, w) => sum + w, 0);
    const durations = weights.map((w) => (duration * w) / totalWeight);

    for (let i = 0; i < durations.length - 1; i++) {
      if (durations[i] < minDuration) {
        const deficit = minDuration - durations[i];
        durations[i] = minDuration;
        durations[i + 1] -= deficit;
      }
    }
    const last = durations.length - 1;
    if (last > 0 && durations[last] < minDuration) {
      const deficit = minDuration - durations[last];
      durations[last] = minDuration;
      durations[last - 1] -= deficit;
    }

    // 兜底：链式借时后仍可能出现极小值，钳制避免闪帧
    return durations.map((d) => Math.max(d, 0.2));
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

  /** 纯文本字幕：一行一条（序号 + 时间轴 + 文本），便于与 SRT 逐行对比 */
  private formatCueText(cues: SubtitleCue[]): string {
    return cues
      .map(
        (cue, index) =>
          `${index + 1}. ${this.formatSrtTime(cue.start)} --> ${this.formatSrtTime(cue.end)}  ${cue.text}`,
      )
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
