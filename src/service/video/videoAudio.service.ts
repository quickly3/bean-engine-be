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

@Injectable()
export class VideoAudioService {
  private readonly logger = new Logger(VideoAudioService.name);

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

    const python = this.configService.get<string>('video.python') || 'python';
    const voice =
      this.configService.get<string>('video.voice') || 'zh-CN-YunxiNeural';
    const fallbackVoice =
      this.configService.get<string>('video.fallbackVoice') ||
      'zh-CN-XiaoxiaoNeural';
    const rate = this.configService.get<string>('video.rate') || '+8%';
    const concurrency =
      this.configService.get<number>('video.concurrency') || 4;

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

    // 并发合成：edge-tts 是独立 python 进程，可安全并行
    this.logger.log(
      `开始配音：${total} 个场景，并发数 ${Math.min(concurrency, total)}`,
    );
    let done = 0;
    await this.runPool(script.scenes, concurrency, async (scene) => {
      const mediaPath = path.join(audioDir, `${scene.id}.mp3`);
      this.logger.log(
        `[配音] 开始 ${scene.id}（${scene.narration.length} 字）`,
      );
      await this.speak(
        scene.narration,
        mediaPath,
        python,
        voice,
        fallbackVoice,
        rate,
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
      const words = this.readWordTimeline(
        `${mediaPath}.words.json`,
        scene.narration,
      );
      const segments = words
        ? this.alignSegmentsToWords(
            this.pickSegments(scene, llmSegments),
            words,
            scene.id,
          )
        : this.pickSegments(scene, llmSegments);
      const cues = this.buildCues(segments, duration, words);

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

  private async speak(
    text: string,
    mediaPath: string,
    python: string,
    voice: string,
    fallbackVoice: string,
    rate: string,
  ): Promise<void> {
    const textPath = `${mediaPath}.txt`;
    const wordsPath = `${mediaPath}.words.json`;
    fs.writeFileSync(textPath, text, 'utf-8');

    try {
      await this.speakWithRetry(
        python,
        textPath,
        mediaPath,
        wordsPath,
        voice,
        rate,
      );
    } catch (error) {
      this.logger.warn(
        `主音色 ${voice} 合成失败，改用备选音色 ${fallbackVoice}: ${this.errorMessage(error)}`,
      );
      await this.speakWithRetry(
        python,
        textPath,
        mediaPath,
        wordsPath,
        fallbackVoice,
        rate,
      );
    }
  }

  private async speakWithRetry(
    python: string,
    textPath: string,
    mediaPath: string,
    wordsPath: string,
    voice: string,
    rate: string,
  ): Promise<void> {
    const args = [
      '-c',
      EDGE_TTS_SCRIPT,
      textPath,
      mediaPath,
      voice,
      rate,
      wordsPath,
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
   * 把切分好的字幕片段对齐到音频时间轴：
   * - 有词级时间戳（WordBoundary）时逐字对齐，间隙（句间停顿）并入前一条保持字幕连续；
   * - 缺失或校验失败时回退比例分配（字数加权 + 句末停顿加成 + 最短展示时长）。
   */
  private buildCues(
    segments: CueSegment[],
    duration: number,
    words: WordTiming[] | null,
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
      const end = next ? Math.max(timing.end, next.start) : timing.end;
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
      while (p > 0 && p < chars.length && charWordIndex[p] === charWordIndex[p - 1]) {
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
      const segText = (chars.slice(start, end).join('') + (after[end - 1] ?? '')).trim();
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
    const aiSegments = this.validateSegments(raw, scene.narration);
    if (aiSegments) {
      return aiSegments;
    }
    if (raw) {
      this.logger.warn(`场景 ${scene.id} AI 字幕切分校验未通过，回退规则切分`);
    }
    return this.splitNarration(scene.narration);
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
      type: 'pro',
    });

    const cleaned = resp
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start === -1 || end <= start) {
      throw new Error('LLM 返回内容中未找到 JSON 对象');
    }
    const parsed = JSON.parse(cleaned.slice(start, end + 1)) as {
      segments?: Record<string, unknown>;
    };
    if (!parsed?.segments || typeof parsed.segments !== 'object') {
      throw new Error('LLM 返回 JSON 缺少 segments');
    }

    const map = new Map<string, string[]>();
    for (const [id, value] of Object.entries(parsed.segments)) {
      if (Array.isArray(value)) {
        map.set(
          id,
          value.map((item) => String(item)),
        );
      }
    }
    this.logger.log(
      `AI 字幕切分完成：命中 ${map.size}/${scenes.length} 个场景`,
    );
    return map;
  }

  /**
   * 校验 AI 切分结果：
   * - 单条不超过 MAX_CUE_CHARS；
   * - 去掉标点与空白后必须与原文完全一致，防止 LLM 改写/遗漏。
   */
  private validateSegments(
    raw: string[] | undefined,
    narration: string,
  ): CueSegment[] | null {
    if (!raw?.length) {
      return null;
    }
    const segments = raw
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
    if (!segments.length) {
      return null;
    }
    if (segments.some((seg) => [...seg].length > MAX_CUE_CHARS)) {
      return null;
    }

    const strip = (value: string) => value.replace(/[^\p{L}\p{N}]/gu, '');
    if (strip(segments.join('')) !== strip(narration)) {
      return null;
    }

    return segments.map((seg) => ({
      text: seg,
      weight: this.segmentWeight(seg, /[!?…]$/.test(seg)),
    }));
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

  /** 选取使左右两段长度最接近的切分点；优先空格，其次英文/数字词边界 */
  private pickSplitIndex(text: string): number {
    const chars = [...text];
    const len = chars.length;
    let bestIndex = Math.floor(len / 2);
    let bestScore = Infinity;
    let bestIsSpace = false;

    for (let i = 1; i < len; i++) {
      const isSpace = chars[i] === ' ';
      if (!isSpace && this.isLatinJunction(chars[i - 1], chars[i])) {
        continue;
      }
      const score = Math.max(i, len - i);
      if (
        score < bestScore ||
        (score === bestScore && isSpace && !bestIsSpace)
      ) {
        bestScore = score;
        bestIndex = i;
        bestIsSpace = isSpace;
      }
    }
    return bestIndex;
  }

  private isLatinJunction(a: string, b: string): boolean {
    return /[A-Za-z0-9]/.test(a) && /[A-Za-z0-9]/.test(b);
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
