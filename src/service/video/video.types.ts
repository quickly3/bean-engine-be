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
  top: VideoSourceItem[];
}

export type VideoSceneType =
  | 'title'
  | 'bullets'
  | 'list'
  | 'article'
  | 'summary'
  | 'outro'
  /** 轻量版式：单条新闻微场景，heading + 短 narration，无 bullets */
  | 'flash'
  /** 大数字版式：bullets[0] 为数字本身，bullets[1] 为数字含义 */
  | 'stat'
  /** 引言版式：bullets[0] 为引言原句，bullets[1] 为说话人与身份 */
  | 'quote'
  /** 对比版式：bullets 每条为"标题|说明"，左右两栏 */
  | 'compare'
  /** 时间线版式：bullets 每条为"时间|事件" */
  | 'timeline'
  /** 步骤版式：bullets 每条为一个动词开头的步骤短句 */
  | 'steps'
  /** 便当格卡片版式：bullets 每条为"标签|正文"，4~6 张卡片 */
  | 'bento'
  /** 指标卡版式：bullets 每条为"数值|指标名|说明"，3~4 个指标 */
  | 'metrics'
  /** 字段表版式：bullets 每条为"字段|内容"，4~8 行 */
  | 'factsheet'
  /** 清单版式：bullets 每条为"标题|说明"，3~5 条 */
  | 'checklist';

/** P2 产出的单场景分镜 */
export interface VideoScene {
  id: string;
  type: VideoSceneType;
  heading: string;
  subheading?: string;
  narration: string;
  bullets: string[];
  /** 场景对应入选新闻的 id（title/summary/outro 等整期场景缺省） */
  sourceId?: number;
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

export interface TokenUsageSummary {
  calls: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  detail: string[];
}

export interface VideoMeta {
  date: string;
  videoPath: string;
  duration: number;
  sceneCount: number;
  sourceCount: number;
  /** 配音提供方：kokoro / edge_tts */
  ttsProvider?: string;
  voice: string;
  elapsedMs: number;
  /** 全流程 AI token 用量汇总，未使用 AI 接口时缺省 */
  tokenUsage?: TokenUsageSummary;
  /** P7 产出的 B站投稿信息文件路径 */
  bilibiliPath?: string;
  /** P8 产出的 B站封面文件路径 */
  bilibiliCoverPath?: string;
}

/** P7 产出的 B站投稿信息（写入 bilibili.json） */
export interface BilibiliVideoInfo {
  date: string;
  /** B站标题（≤80 字） */
  title: string;
  /** 视频简介（≤2000 字） */
  desc: string;
  /** 一级分区 */
  分区: string;
  /** 二级分区 */
  二级分区: string;
  /** 标签（≤10 个，每个 ≤20 字） */
  标签: string[];
}

/** 场景音频结束后追加的呼吸停顿（秒），画面与字幕共用 */
export const SCENE_PADDING_SECONDS = 0.3;

/** 全局字幕文件名（位于视频工作目录） */
export const SUBTITLE_FILE_NAME = 'subtitles.srt';

/** 全局字幕纯文本文件名（与 subtitles.srt 同源，便于逐行对比） */
export const SUBTITLE_TEXT_FILE_NAME = 'subtitles.txt';

/** B站投稿信息文件名（Markdown 格式，位于视频工作目录） */
export const BILIBILI_FILE_NAME = 'bilibili.md';

/** B站封面文件名（位于视频工作目录） */
export const BILIBILI_COVER_FILE_NAME = 'bilibili-cover.png';

/** B站封面 HTML 源文件名（调试用，位于视频工作目录） */
export const BILIBILI_COVER_HTML_FILE_NAME = 'bilibili-cover.html';
