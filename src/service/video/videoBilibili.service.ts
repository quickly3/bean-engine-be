import { Injectable, Logger } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import { DeepSeekService } from 'src/service/ai/deepseek.service';
import { VIDEO_BILIBILI_DESC_PROMPT } from 'src/prompts/video-bilibili-desc.prompt';
import { VIDEO_BILIBILI_COVER_PROMPT } from 'src/prompts/video-bilibili-cover.prompt';
import { parseModelJson } from './utils/json.util';
import { probeDuration } from './utils/ffmpeg.util';
import { renderBilibiliCoverHtml } from './templates/bilibili-cover.template';
import { VideoFrameService } from './videoFrame.service';
import {
  BILIBILI_COVER_FILE_NAME,
  BILIBILI_COVER_HTML_FILE_NAME,
  BILIBILI_FILE_NAME,
  BilibiliVideoInfo,
  SCENE_PADDING_SECONDS,
  VideoScript,
  VideoSource,
} from './video.types';

/**
 * B站标题（引号内主标题部分）上限（字）。
 * 落盘时会拼接「"… 【Hacknews AI 日报 日期】」后缀（约 28 字），
 * 收紧到 52 保证整体不超过 B站标题 80 字上限
 */
const MAX_TITLE_LENGTH = 52;
/** B站简介上限（字） */
const MAX_DESC_LENGTH = 2000;
/** B站单视频标签上限 */
const MAX_TAGS = 10;
/** 单个标签上限（字） */
const MAX_TAG_LENGTH = 20;
/** 标签兜底集合（与内容无关的固定流量词） */
const DEFAULT_TAGS = [
  'AI',
  '人工智能',
  'HackerNews',
  '大模型',
  '开源',
  '程序员',
  '科技新闻',
  '科技日报',
];
/** 合法的 B站分区组合（一级 → 可选二级） */
const VALID_ZONES: Record<string, string[]> = {
  科技: ['人工智能', '科技资讯', '编程技术', '计算机技术'],
  知识: ['科技科普', '科学科普'],
};
const DEFAULT_FIRST_ZONE = '科技';
const DEFAULT_SECOND_ZONE = '科技资讯';

/** 单条简介输入摘要的最大长度 */
const DESC_SUMMARY_MAX_LENGTH = 300;

/** 封面主标题上限（码点，超出才截断；模板按字长自适应缩小字号） */
const MAX_HEADLINE_LENGTH = 24;
/** 封面副标题上限（码点） */
const MAX_SUBLINE_LENGTH = 24;
/** 封面标签数量上限 */
const MAX_COVER_TAGS = 4;
/** 单个封面标签上限（码点，容纳 Anthropic 等英文专名） */
const MAX_COVER_TAG_LENGTH = 12;

/** LLM 返回的封面文案原始结构 */
interface RawBilibiliCoverCopy {
  headline?: unknown;
  subline?: unknown;
  tags?: unknown;
}

/** LLM 返回的投稿信息原始结构 */
interface RawBilibiliInfo {
  title?: unknown;
  desc?: unknown;
  分区?: unknown;
  二级分区?: unknown;
  标签?: unknown;
}

/**
 * P7 B站简介：依据播讲稿与新闻摘要生成 B站投稿信息（bilibili.json）。
 * LLM 调用失败时回退规则生成，保证不阻塞视频主流程。
 */
@Injectable()
export class VideoBilibiliService {
  private readonly logger = new Logger(VideoBilibiliService.name);

  /** 本服务所有 LLM 调用使用的模型，由 pipeline 在流程开始时设置 */
  modelType: 'flash' | 'pro' = 'flash';

  /** 是否开启 LLM thinking 模式，由 pipeline 在流程开始时设置，默认开启 */
  thinking = true;

  constructor(
    private readonly deepSeekService: DeepSeekService,
    private readonly frameService: VideoFrameService,
  ) {}

  /** 生成并写入 bilibili.md（Markdown 投稿信息），返回投稿信息 */
  async generateDesc(
    script: VideoScript,
    source: VideoSource | null | undefined,
    workdir: string,
  ): Promise<BilibiliVideoInfo> {
    const info = await this.buildInfo(script, source);
    const outPath = path.join(workdir, BILIBILI_FILE_NAME);
    fs.writeFileSync(outPath, this.renderBilibiliMarkdown(info), 'utf-8');
    this.logger.log(`B站简介生成完成：${outPath}`);
    return info;
  }

  /** 渲染 B站投稿信息 Markdown：分节展示标题/简介/分区/标签，便于直接复制到投稿表单 */
  private renderBilibiliMarkdown(info: BilibiliVideoInfo): string {
    return [
      `# B站投稿信息（${info.date}）`,
      '',
      '## 标题',
      '',
      `${info.title} 【Hacknews AI 日报 ${info.date}】`,
      '',
      '## 简介',
      '',
      info.desc,
      '',
      '## 分区',
      '',
      `- 一级分区：${info.分区}`,
      `- 二级分区：${info.二级分区}`,
      '',
      '## 标签',
      '',
      info.标签.join('、'),
      '',
    ].join('\n');
  }

  /** 组装投稿信息：LLM 生成优先，失败回退规则生成 */
  private async buildInfo(
    script: VideoScript,
    source: VideoSource | null | undefined,
  ): Promise<BilibiliVideoInfo> {
    try {
      const payload = await this.buildPayload(script, source);
      const resp = await this.deepSeekService.chatWithSystem({
        system: '你是严谨的 B站科技区运营编辑，只输出合法 JSON。',
        message: `${VIDEO_BILIBILI_DESC_PROMPT}${JSON.stringify(payload)}`,
        type: this.modelType,
        thinking: this.thinking ? { type: 'enabled' } : undefined,
        label: 'B站简介生成',
      });
      const parsed = parseModelJson<RawBilibiliInfo>(resp, this.logger);
      const info = this.normalizeInfo(parsed, script.date);
      this.logger.log('B站简介生成成功（LLM）');
      return info;
    } catch (error) {
      this.logger.warn(
        `B站简介 LLM 生成失败，回退规则生成: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
      return this.buildFallbackInfo(script);
    }
  }

  /** P8 B站封面：LLM 生成封面文案（失败规则兜底）并渲染 bilibili-cover.png */
  async generateCover(script: VideoScript, workdir: string): Promise<string> {
    const copy = await this.buildCoverCopy(script);
    const html = renderBilibiliCoverHtml(
      copy,
      script.date,
      script.scenes.length,
    );

    const htmlPath = path.join(workdir, BILIBILI_COVER_HTML_FILE_NAME);
    fs.writeFileSync(htmlPath, html, 'utf-8');

    const coverPath = path.join(workdir, BILIBILI_COVER_FILE_NAME);
    await this.frameService.renderHtmlToPng(html, coverPath);
    this.logger.log(
      `B站封面渲染完成：${coverPath}（主标题：${copy.headline}）`,
    );
    return coverPath;
  }

  /** 封面文案：LLM 生成优先，失败回退规则生成 */
  private async buildCoverCopy(script: VideoScript) {
    try {
      const payload = {
        date: script.date,
        scriptTitle: script.title,
        news: script.scenes
          .filter((scene) => scene.sourceId !== undefined)
          .map((scene) => ({
            heading: scene.heading,
            narration: scene.narration,
          })),
      };
      const resp = await this.deepSeekService.chatWithSystem({
        system: '你是严谨的 B站科技区运营编辑，只输出合法 JSON。',
        message: `${VIDEO_BILIBILI_COVER_PROMPT}${JSON.stringify(payload)}`,
        type: this.modelType,
        thinking: this.thinking ? { type: 'enabled' } : undefined,
        label: 'B站封面文案生成',
      });
      const parsed = parseModelJson<RawBilibiliCoverCopy>(resp, this.logger);
      const copy = this.normalizeCoverCopy(parsed, script);
      this.logger.log('B站封面文案生成成功（LLM）');
      return copy;
    } catch (error) {
      this.logger.warn(
        `B站封面文案 LLM 生成失败，回退规则生成: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
      return this.buildFallbackCoverCopy(script);
    }
  }

  /** 封面文案归一化：主标题/副标题/标签按码点截断并限量 */
  private normalizeCoverCopy(
    parsed: RawBilibiliCoverCopy,
    script: VideoScript,
  ) {
    const headline =
      this.asText(parsed.headline) || this.fallbackHeadline(script);
    const subline =
      this.asText(parsed.subline) ||
      `${script.date} · 今日 ${script.scenes.length} 条精选`;
    return {
      headline: this.truncate(headline, MAX_HEADLINE_LENGTH),
      subline: this.truncate(subline, MAX_SUBLINE_LENGTH),
      tags: this.normalizeCoverTags(parsed.tags),
    };
  }

  /** LLM 失败时的规则兜底文案：主标题取第一条新闻标题，标签留空由模板隐藏 */
  private buildFallbackCoverCopy(script: VideoScript) {
    return {
      headline: this.fallbackHeadline(script),
      subline: `${script.date} · 今日 ${script.scenes.length} 条精选`,
      tags: [] as string[],
    };
  }

  /** 兜底主标题：优先第一条新闻场景的 heading，缺省用剧本标题 */
  private fallbackHeadline(script: VideoScript): string {
    const firstNews = script.scenes.find(
      (scene) => scene.sourceId !== undefined,
    );
    return this.truncate(
      firstNews?.heading || script.title,
      MAX_HEADLINE_LENGTH,
    );
  }

  /** 封面标签归一化：拆分隔符、去空去重、逐个截断、限量 4 个 */
  private normalizeCoverTags(raw: unknown): string[] {
    const list = Array.isArray(raw) ? raw : [raw];
    const tags: string[] = [];
    for (const item of list) {
      if (typeof item !== 'string') {
        continue;
      }
      for (const part of item.split(/[,，、;；|]/)) {
        const tag = part.trim();
        if (!tag) {
          continue;
        }
        const truncated = this.truncate(tag, MAX_COVER_TAG_LENGTH);
        if (!tags.includes(truncated)) {
          tags.push(truncated);
        }
        if (tags.length >= MAX_COVER_TAGS) {
          return tags;
        }
      }
    }
    return tags;
  }

  /** 组装给 LLM 的输入：日期、新闻清单（含场景起始时间码）与高分新闻摘要 */
  private async buildPayload(
    script: VideoScript,
    source: VideoSource | null | undefined,
  ) {
    const summaryById = new Map<number, string>();
    if (source?.items?.length) {
      for (const item of source.items) {
        summaryById.set(item.id, item.summaryCn);
      }
    }

    let cursor = 0;
    const news = [];
    for (const scene of script.scenes) {
      const summary =
        scene.sourceId !== undefined
          ? summaryById.get(scene.sourceId) || ''
          : '';
      news.push({
        sceneId: scene.id,
        type: scene.type,
        heading: scene.heading,
        narration: scene.narration,
        bullets: scene.bullets,
        /** 场景起始时间码（MM:SS），按音频时长累加；无配音产物时省略 */
        startTime: this.formatTimecode(cursor),
        summary: summary
          ? Array.from(summary).slice(0, DESC_SUMMARY_MAX_LENGTH).join('')
          : undefined,
      });
      cursor +=
        (await this.probeSceneDuration(script, scene.id)) +
        SCENE_PADDING_SECONDS;
    }

    return {
      date: script.date,
      scriptTitle: script.title,
      news,
      top: (source?.top || []).map((item) => ({
        title: item.titleCn || item.title,
        score: item.score,
      })),
    };
  }

  /** 读取场景配音时长；配音产物缺失时返回 0（时间码降级为顺序示意） */
  private async probeSceneDuration(
    script: VideoScript,
    sceneId: string,
  ): Promise<number> {
    const audioPath = path.join(
      process.cwd(),
      'output',
      'videos',
      script.date,
      'audio',
      `${sceneId}.mp3`,
    );
    if (!fs.existsSync(audioPath)) {
      return 0;
    }
    try {
      return await probeDuration(audioPath);
    } catch {
      return 0;
    }
  }

  /** 秒 → MM:SS 时间码 */
  private formatTimecode(seconds: number): string {
    const total = Math.max(0, Math.floor(seconds));
    const mm = String(Math.floor(total / 60)).padStart(2, '0');
    const ss = String(total % 60).padStart(2, '0');
    return `${mm}:${ss}`;
  }

  /** 字段归一化与硬约束：标题/简介截断、分区合法性、标签去重限数 */
  private normalizeInfo(
    parsed: RawBilibiliInfo,
    date: string,
  ): BilibiliVideoInfo {
    const title = this.asText(parsed.title) || `Hacknews AI日报 · ${date}`;
    const desc = this.asMultilineText(parsed.desc);

    const firstZone = this.asText(parsed.分区);
    const secondZone = this.asText(parsed.二级分区);
    const validSeconds = VALID_ZONES[firstZone];
    return {
      date,
      title: this.truncate(title, MAX_TITLE_LENGTH),
      desc: this.truncate(desc, MAX_DESC_LENGTH),
      分区: validSeconds ? firstZone : DEFAULT_FIRST_ZONE,
      二级分区:
        validSeconds && validSeconds.includes(secondZone)
          ? secondZone
          : DEFAULT_SECOND_ZONE,
      标签: this.normalizeTags(parsed.标签),
    };
  }

  /** LLM 失败时的规则兜底：标题用剧本标题，简介由场景标题清单拼接 */
  private buildFallbackInfo(script: VideoScript): BilibiliVideoInfo {
    const lines = script.scenes.map((scene) => `${scene.heading}`);
    const desc = [
      `${script.date} HackerNews AI 日报，本期共 ${lines.length} 条内容。`,
      '本期内容：',
      ...lines,
      '数据来源：HackerNews，由 AI 筛选并生成中文摘要与讲解脚本',
      '本视频由 AI 生成口播、画面与字幕，内容仅供参考',
    ].join('\n');

    return {
      date: script.date,
      title: this.truncate(script.title, MAX_TITLE_LENGTH),
      desc: this.truncate(desc, MAX_DESC_LENGTH),
      分区: DEFAULT_FIRST_ZONE,
      二级分区: DEFAULT_SECOND_ZONE,
      标签: [...DEFAULT_TAGS],
    };
  }

  /**
   * 标签归一化：拆分混入的分隔符、去空去重、逐个截断、限量 10 个；
   * 不足时用固定流量词补齐，保证投稿时可直接使用
   */
  private normalizeTags(raw: unknown): string[] {
    const list = Array.isArray(raw) ? raw : [raw];
    const tags: string[] = [];
    for (const item of list) {
      if (typeof item !== 'string') {
        continue;
      }
      for (const part of item.split(/[,，、;；|]/)) {
        const tag = part.trim();
        if (!tag) {
          continue;
        }
        const truncated = this.truncate(tag, MAX_TAG_LENGTH);
        if (!tags.includes(truncated)) {
          tags.push(truncated);
        }
      }
    }
    for (const tag of DEFAULT_TAGS) {
      if (tags.length >= MAX_TAGS) {
        break;
      }
      if (!tags.includes(tag)) {
        tags.push(tag);
      }
    }
    return tags.slice(0, MAX_TAGS);
  }

  private asText(value: unknown): string {
    return typeof value === 'string' ? value.trim() : '';
  }

  /** 简介类多行文本：统一换行符，去掉首尾空行 */
  private asMultilineText(value: unknown): string {
    return typeof value === 'string'
      ? value.replace(/\r\n?/g, '\n').trim()
      : '';
  }

  /** 按码点截断，避免切开 emoji 等代理对 */
  private truncate(text: string, max: number): string {
    if (text.length <= max) {
      return text;
    }
    return Array.from(text).slice(0, max).join('');
  }
}
