/** 取数得到的单条 HackNews 数据 */
export interface VideoSourceItem {
  id: number;
  title: string;
  titleCn: string | null;
  summaryCn: string;
  url: string | null;
  domain: string | null;
  category: string | null;
  score: number | null;
}

/** P1 取数结果 */
export interface VideoSource {
  total: number;
  items: VideoSourceItem[];
  byCategory: { name: string; items: VideoSourceItem[] }[];
  top: VideoSourceItem[];
}

export type VideoSceneType =
  | 'title'
  | 'bullets'
  | 'list'
  | 'article'
  | 'summary'
  | 'outro';

/** P2 产出的单场景分镜 */
export interface VideoScene {
  id: string;
  type: VideoSceneType;
  heading: string;
  subheading?: string;
  narration: string;
  bullets: string[];
  /** 配音缓存键，基于 narration 计算 */
  sourceHash: string;
}

/** P2 产出的播讲稿 */
export interface VideoScript {
  date: string;
  title: string;
  scenes: VideoScene[];
}

export interface SubtitleCue {
  start: number;
  end: number;
  text: string;
}

/** P3 单场景配音结果 */
export interface SceneAudio {
  sceneId: string;
  audioPath: string;
  /** 相对工作目录的逐场景字幕文件（烧录用，时间轴相对场景起点） */
  subtitlePath: string;
  /** 音频真实时长（秒） */
  duration: number;
  /** 按 narration 切分出的本场景字幕（相对场景起点） */
  cues: SubtitleCue[];
}

/** P4 单场景画面结果 */
export interface SceneFrame {
  sceneId: string;
  framePath: string;
}

export interface VideoMeta {
  date: string;
  videoPath: string;
  duration: number;
  sceneCount: number;
  sourceCount: number;
  voice: string;
  elapsedMs: number;
}

/** 场景音频结束后追加的呼吸停顿（秒），画面与字幕共用 */
export const SCENE_PADDING_SECONDS = 0.3;

/** 全局字幕文件名（位于视频工作目录） */
export const SUBTITLE_FILE_NAME = 'subtitles.srt';

/** 全局字幕纯文本文件名（与 subtitles.srt 同源，便于逐行对比） */
export const SUBTITLE_TEXT_FILE_NAME = 'subtitles.txt';
