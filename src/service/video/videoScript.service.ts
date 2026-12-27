import { Injectable, Logger } from '@nestjs/common';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { PrismaService } from 'src/prisma/prisma.service';
import { DeepSeekService } from 'src/service/ai/deepseek.service';
import { VIDEO_SCRIPT_PROMPT } from 'src/prompts/video-script.prompt';
import { VIDEO_NEWS_FILTER_PROMPT } from 'src/prompts/video-news-filter.prompt';
import {
  VideoScene,
  VideoSceneType,
  VideoScript,
  VideoSource,
  VideoSourceItem,
} from './video.types';
import { HACKNEWS_CATEGORY } from 'src/enum/enum';
import moment from 'moment';

const SCENE_TYPES: VideoSceneType[] = [
  'title',
  'bullets',
  'list',
  'article',
  'summary',
  'outro',
  'flash',
  'stat',
  'quote',
  'compare',
  'timeline',
  'steps',
  'bento',
  'metrics',
  'factsheet',
  'checklist',
];

const SUMMARY_INPUT_MAX_LENGTH = 2400;

/** 单期视频最多入选的新闻条数：每条新闻一个场景，场景总数可控 */
const MAX_SELECTED_NEWS = 15;

// 结构化摘要"内容概述"段的最短可用长度，低于此值回退为整体截断
const SUMMARY_OVERVIEW_MIN_LENGTH = 200;

const MAX_SCRIPT_ATTEMPTS = 4;

// 提示词禁止的指代词与承接词，命中说明模型违反了指代规则
export const BANNED_REFERENCE_PATTERN =
  /它|它们|其它|上述|这家|这款|该产品|该工具|该模型|该公司|该项目|该功能|刚才提到|上一条|前面提到|接下来我们看/g;

@Injectable()
export class VideoScriptService {
  private readonly logger = new Logger(VideoScriptService.name);

  /** 本服务所有 LLM 调用使用的模型，由 pipeline 在流程开始时设置 */
  modelType: 'flash' | 'pro' = 'flash';

  /** 是否开启 LLM thinking 模式，由 pipeline 在流程开始时设置，默认开启 */
  thinking = true;

  constructor(
    private readonly prisma: PrismaService,
    private readonly deepSeekService: DeepSeekService,
  ) {}

  async fetchSourceRaw(saveToFile = false) {
    const yesterday = moment().subtract(1, 'day');
    const rows = await this.prisma.hackNews.findMany({
      where: {
        summary_cn: { not: null },
        category: HACKNEWS_CATEGORY.AI_APPLICATION,
        createdAt: {
          gte: yesterday.startOf('day').toDate(),
          lte: yesterday.endOf('day').toDate(),
        },
      },
      select: {
        id: true,
        title: true,
        title_cn: true,
        summary_cn: true,
        url: true,
        domain: true,
        category: true,
        score: true,
      },
      orderBy: { id: 'desc' },
    });

    if (saveToFile) {
      const outputDir = path.join(process.cwd(), 'output');
      const filePath = path.join(outputDir, 'video-news.json');
      fs.writeFileSync(filePath, JSON.stringify(rows, null, 2));
    }
    return rows;
  }

  /**
   * P1：取昨日全部有中文摘要的 AI 应用类 HackNews
   */
  async fetchSource(): Promise<VideoSource> {
    const rows = await this.fetchSourceRaw();

    const items: VideoSourceItem[] = rows.map((row) => ({
      id: row.id,
      title: row.title || '',
      titleCn: row.title_cn,
      summaryCn: row.summary_cn,
      url: row.url,
      domain: row.domain,
      category: row.category,
      score: row.score,
    }));

    if (items.length < 3) {
      throw new Error(
        `摘要数据不足：仅取到 ${items.length} 条有 summary_cn 的新闻，至少需要 3 条`,
      );
    }

    // 筛选：优先使用人工终选名单（交互选题保存的结果），无终选时走 AI 自动筛选
    const manualIds = await this.getManualSelectedIds(items);
    let filteredIds: number[];
    if (manualIds.length >= 3) {
      this.logger.log(
        `使用人工终选名单：${manualIds.length} 条，跳过 AI 自动筛选`,
      );
      filteredIds = manualIds;
    } else {
      if (manualIds.length > 0) {
        this.logger.warn(
          `人工终选名单仅 ${manualIds.length} 条（不足 3 条），回退 AI 自动筛选`,
        );
      }
      filteredIds = await this.filterNewsIds(items);
    }
    let finalItems = filteredIds
      ? items.filter((item) => filteredIds.includes(item.id))
      : items;
    if (finalItems.length < 3) {
      this.logger.warn(
        `AI 筛选后仅剩 ${finalItems.length} 条，回退为全量 ${items.length} 条`,
      );
      finalItems = items;
    }

    const top = [...finalItems]
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
      .slice(0, 3);

    this.logger.log(`取数完成：${finalItems.length}/${items.length} 条新闻`);

    return { total: finalItems.length, items: finalItems, top };
  }

  /**
   * 读取交互选题保存的人工终选名单（昨日 selected = true 的记录），
   * 过滤为当前候选集内合法 id 并截断到上限；无终选记录时返回空数组
   */
  private async getManualSelectedIds(items: VideoSourceItem[]): Promise<number[]> {
    const yesterday = moment().subtract(1, 'day').format('YYYY-MM-DD');
    try {
      const rows = await this.prisma.hackNewsVideoAnalysis.findMany({
        where: {
          reportDate: new Date(`${yesterday}T00:00:00.000Z`),
          selected: true,
        },
        select: { hackNewsId: true },
        orderBy: { totalScore: 'desc' },
      });
      const validIds = new Set(items.map((item) => item.id));
      return [
        ...new Set(rows.map((row) => row.hackNewsId).filter((id) => validIds.has(id))),
      ].slice(0, MAX_SELECTED_NEWS);
    } catch (error) {
      this.logger.warn(
        `读取人工终选名单失败，回退 AI 自动筛选: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
      return [];
    }
  }

  /**
   * P1.5：调用 LLM 筛选适合口播讲解的新闻，返回符合条件的新闻 id
   */
  private async filterNewsIds(items: VideoSourceItem[]): Promise<number[]> {
    const payload = items.map((item) => ({
      id: item.id,
      title: item.titleCn || item.title,
      summary: this.trimSummary(item.summaryCn),
      domain: item.domain,
      score: item.score,
    }));

    this.logger.log(`开始 AI 筛选新闻：共 ${items.length} 条...`);
    try {
      const resp = await this.deepSeekService.chatWithSystem({
        system: '你是严谨的科技视频选题编辑，只输出合法 JSON。',
        message: `${VIDEO_NEWS_FILTER_PROMPT}${JSON.stringify(payload)}`,
        type: this.modelType,
        thinking: this.thinking ? { type: 'enabled' } : undefined,
        label: 'AI 筛选新闻',
      });

      const parsed = this.parseModelJson<{ ids?: unknown[] }>(resp);
      const validIds = new Set(items.map((item) => item.id));
      const ids = [
        ...new Set(
          (parsed.ids || [])
            .map((id) => Number(id))
            .filter((id) => Number.isInteger(id) && validIds.has(id)),
        ),
      ].slice(0, MAX_SELECTED_NEWS);
      this.logger.log(`AI 筛选完成：保留 ${ids.length}/${items.length} 条`);
      return ids;
    } catch (error) {
      this.logger.warn(
        `AI 筛选失败，跳过过滤使用全量数据: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
      return items.slice(0, MAX_SELECTED_NEWS).map((item) => item.id);
    }
  }

  /**
   * P2：调用 LLM 生成播讲稿与分镜，并写入 script.json
   */
  async buildScript(
    source: VideoSource,
    date: string,
    workdir: string,
  ): Promise<VideoScript> {
    const payload = {
      date,
      total: source.total,
      items: source.items.map((item) => ({
        id: item.id,
        title: item.titleCn || item.title,
        summary: this.trimSummary(item.summaryCn),
        category: item.category,
        domain: item.domain,
        score: item.score,
      })),
      top: source.top.map((item) => ({
        title: item.titleCn || item.title,
        summary: this.trimSummary(item.summaryCn),
      })),
    };

    this.logger.log('开始生成播讲稿...');
    let script: VideoScript | undefined;
    let violations: string[] = [];

    for (let attempt = 1; attempt <= MAX_SCRIPT_ATTEMPTS; attempt++) {
      const feedback = violations.length
        ? `\n\n上一次输出违反了以下规则，必须全部修复：\n${violations.join(
            '\n',
          )}\n请修复上述问题，重新输出完整 JSON，结构与字段保持不变。`
        : '';

      const resp = await this.deepSeekService.chatWithSystem({
        system: '你是严谨的中文科技播讲稿编辑，只输出合法 JSON。',
        message: `${VIDEO_SCRIPT_PROMPT}${JSON.stringify(payload)}${feedback}`,
        type: this.modelType,
        thinking: this.thinking ? { type: 'enabled' } : undefined,
        label: `播讲稿生成（第 ${attempt} 次）`,
      });

      const parsed = this.parseScriptJson(resp);
      const scenes = this.normalizeScenes(parsed.scenes);
      if (scenes.length < 3) {
        throw new Error(`分镜数量不足：仅解析到 ${scenes.length} 个场景`);
      }

      script = {
        date,
        title: this.asText(parsed.title) || `Hacknews AI日报 · ${date}`,
        scenes,
      };
      violations = [
        ...this.findReferenceViolations(script),
        ...this.findStructureViolations(script),
      ];

      if (violations.length === 0) {
        break;
      }
      this.logger.warn(
        `第 ${attempt} 次生成命中 ${violations.length} 处规则问题，重试...`,
      );
    }

    if (!script) {
      throw new Error('播讲稿生成失败：未获得有效结果');
    }
    if (violations.length > 0) {
      this.logger.warn(
        `重试 ${MAX_SCRIPT_ATTEMPTS} 次后仍有 ${violations.length} 处规则问题，采用最后一次结果`,
      );
    }

    fs.writeFileSync(
      path.join(workdir, 'script.json'),
      JSON.stringify(script, null, 2),
      'utf-8',
    );
    this.logger.log(`播讲稿生成完成：${script.scenes.length} 个场景`);
    return script;
  }

  /**
   * 截断供 LLM 使用的摘要：
   * 优先提取开头概述段（结构化摘要的"## 内容概述"整节，或历史数据无标题时的第一段），
   * 避免拦腰截断丢失关键事实；概述段过短或不存在时回退为整体截断
   */
  private trimSummary(summary: string): string {
    if (summary.length <= SUMMARY_INPUT_MAX_LENGTH) {
      return summary;
    }
    const overview = this.extractOverview(summary);
    if (overview.length >= SUMMARY_OVERVIEW_MIN_LENGTH) {
      return this.safeSlice(overview, SUMMARY_INPUT_MAX_LENGTH);
    }
    return this.safeSlice(summary, SUMMARY_INPUT_MAX_LENGTH);
  }

  /**
   * 按码点截断字符串：普通 slice 可能把 emoji 等代理对从中间切开，
   * 产生非法的孤立代理字符，导致 JSON.stringify 生成 API 侧无法解析的 JSON
   */
  private safeSlice(text: string, max: number): string {
    if (text.length <= max) {
      return text;
    }
    return Array.from(text).slice(0, max).join('');
  }

  /**
   * 解析 LLM 返回的 JSON：剥掉 markdown 代码块、提取首尾大括号之间的内容；
   * 解析失败时先修复常见格式问题（字符串内裸换行/制表符、尾逗号）再重试
   */
  private parseModelJson<T>(content: string): T {
    const cleaned = content
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start === -1 || end === -1 || end <= start) {
      throw new Error('LLM 返回内容中未找到 JSON 对象');
    }
    const jsonText = cleaned.slice(start, end + 1);
    try {
      return JSON.parse(jsonText) as T;
    } catch {
      this.logger.warn('LLM 返回的 JSON 存在格式问题，自动修复后重新解析');
      return JSON.parse(this.repairJsonText(jsonText)) as T;
    }
  }

  /**
   * 逐字符修复 JSON 文本：只处理字符串字面量内部的裸控制字符与对象/数组末尾的逗号
   */
  private repairJsonText(text: string): string {
    let out = '';
    let inString = false;
    let escaped = false;
    for (const ch of text) {
      if (inString) {
        if (escaped) {
          escaped = false;
          out += ch;
          continue;
        }
        if (ch === '\\') {
          escaped = true;
          out += ch;
          continue;
        }
        if (ch === '"') {
          inString = false;
          out += ch;
          continue;
        }
        if (ch === '\n') {
          out += '\\n';
          continue;
        }
        if (ch === '\r') {
          continue;
        }
        if (ch === '\t') {
          out += '\\t';
          continue;
        }
        out += ch;
        continue;
      }
      if (ch === '"') {
        inString = true;
      }
      out += ch;
    }
    return out.replace(/,\s*([}\]])/g, '$1');
  }

  /**
   * 提取摘要开头的概述段：
   * 结构化摘要取"## 内容概述"整节；历史数据没有该标题，上来第一段就是概述
   */
  private extractOverview(summary: string): string {
    const sectionMatch = summary.match(
      /^#{1,3}\s*内容概述\s*\n([\s\S]*?)(?=\n##\s|$)/,
    );
    if (sectionMatch) {
      return sectionMatch[1].trim();
    }
    const paragraphMatch = summary.match(/^[\s\S]*?(?=\n\n|\n##\s|$)/);
    return paragraphMatch ? paragraphMatch[0].trim() : '';
  }

  /**
   * 扫描 narration 与 bullets，找出违反指代规则的片段
   */
  private findReferenceViolations(script: VideoScript): string[] {
    const out: string[] = [];
    for (const scene of script.scenes) {
      for (const text of [scene.narration, ...scene.bullets]) {
        const matches = text.match(BANNED_REFERENCE_PATTERN);
        if (matches && matches.length > 0) {
          out.push(
            `场景 ${scene.id}（${scene.type}）："${text.slice(0, 60)}"，命中：${[
              ...new Set(matches),
            ].join('、')}`,
          );
        }
      }
    }
    return out;
  }

  /** 新闻场景版式（每条新闻一个场景，按内容特征自由选型） */
  private static readonly NEWS_SCENE_TYPES: VideoSceneType[] = [
    'article',
    'stat',
    'quote',
    'compare',
    'timeline',
    'steps',
    'flash',
    'bento',
    'metrics',
    'factsheet',
    'checklist',
  ];

  private static readonly NEWS_MAX_NARRATION = 70;
  private static readonly MAX_SUMMARIES = 2;

  /** 结构化卡片版式的 bullets 条数与字段格式约定 */
  private static readonly STRUCTURED_SCENE_RULES: Partial<
    Record<
      VideoSceneType,
      { min: number; max: number; fields: number; format: string }
    >
  > = {
    bento: { min: 4, max: 6, fields: 2, format: '标签|正文' },
    metrics: { min: 3, max: 4, fields: 3, format: '数值|指标名|说明' },
    factsheet: { min: 4, max: 8, fields: 2, format: '字段|内容' },
    checklist: { min: 3, max: 5, fields: 2, format: '标题|说明' },
  };

  /**
   * 结构校验：趋势总结数量、各版式 narration 长度上限。
   * 长度是听感与总时长的硬约束，超限直接进反馈重试闭环。
   */
  private findStructureViolations(script: VideoScript): string[] {
    const out: string[] = [];
    const newsTypes = VideoScriptService.NEWS_SCENE_TYPES;
    const summaries = script.scenes.filter((scene) => scene.type === 'summary');

    if (summaries.length > VideoScriptService.MAX_SUMMARIES) {
      out.push(
        `趋势总结共 ${summaries.length} 个场景，超过 2 个上限，请合并后重新输出完整 JSON。`,
      );
    }

    // 重复新闻检测：同一新闻重复出现会直接讲两遍
    const seen = new Map<string, string>();
    for (const scene of script.scenes) {
      const key = scene.heading.replace(/\s+/g, '');
      if (key && seen.has(key)) {
        out.push(
          `场景 ${scene.id}（${scene.type}）heading 与场景 ${seen.get(key)} 重复："${scene.heading}"。每条新闻全片只能出现一次，请把重复场景替换为尚未讲过的入选新闻，或直接删除该场景，重新输出完整 JSON。`,
        );
      } else if (key) {
        seen.set(key, scene.id);
      }
    }
    for (const scene of script.scenes) {
      const length = [...scene.narration].length;
      if (
        newsTypes.includes(scene.type) &&
        length > VideoScriptService.NEWS_MAX_NARRATION
      ) {
        out.push(
          `新闻场景 ${scene.id}（${scene.type}）narration ${length} 字，超过 60 字上限，主内容必须写在 bullets 里，narration 只讲大意和结论（flash 为一句话事实加半句评价）。`,
        );
      }
      if (scene.type === 'article') {
        if (scene.bullets.length < 4 || scene.bullets.length > 8) {
          out.push(
            `新闻场景 ${scene.id}（article）bullets 共 ${scene.bullets.length} 条，必须是 4~8 条（每条不超过 60 字，带完整主语），把摘要里的细节尽量都写进画面要点。`,
          );
        }
      }
      if (scene.type === 'timeline' || scene.type === 'steps') {
        if (scene.bullets.length < 3 || scene.bullets.length > 6) {
          out.push(
            `新闻场景 ${scene.id}（${scene.type}）bullets 共 ${scene.bullets.length} 条，必须是 3~6 条，内容写得更具体、写清谁做了什么。`,
          );
        }
      }
      if (scene.type === 'flash') {
        if (scene.bullets.length < 2 || scene.bullets.length > 4) {
          out.push(
            `新闻场景 ${scene.id}（flash）bullets 共 ${scene.bullets.length} 条，必须是 2~4 条（每条不超过 60 字，带完整主语），把摘要里的关键细节写进画面要点。`,
          );
        }
      }
      if (scene.type === 'stat') {
        if (scene.bullets.length < 3 || scene.bullets.length > 5) {
          out.push(
            `新闻场景 ${scene.id}（stat）bullets 共 ${scene.bullets.length} 条，必须是 3~5 条：第 1 条主数字、第 2 条主数字含义、第 3~5 条支撑要点（每条不超过 60 字）。`,
          );
        }
        const longDetail = scene.bullets
          .slice(2)
          .find((bullet) => [...bullet].length > 60);
        if (longDetail) {
          out.push(
            `新闻场景 ${scene.id}（stat）支撑要点超过 60 字："${longDetail.slice(0, 30)}…"，请压缩后重新输出完整 JSON。`,
          );
        }
      }
      if (scene.type === 'quote') {
        if (scene.bullets.length < 3 || scene.bullets.length > 5) {
          out.push(
            `新闻场景 ${scene.id}（quote）bullets 共 ${scene.bullets.length} 条，必须是 3~5 条：第 1 条引言原句、第 2 条说话人身份、第 3~5 条背景或相关事实（每条不超过 60 字）。`,
          );
        }
        const longDetail = scene.bullets
          .slice(2)
          .find((bullet) => [...bullet].length > 60);
        if (longDetail) {
          out.push(
            `新闻场景 ${scene.id}（quote）背景要点超过 60 字："${longDetail.slice(0, 30)}…"，请压缩后重新输出完整 JSON。`,
          );
        }
      }
      if (scene.type === 'summary') {
        if (scene.bullets.length < 4 || scene.bullets.length > 6) {
          out.push(
            `趋势总结场景 ${scene.id}（summary）bullets 共 ${scene.bullets.length} 条，必须是 4~6 条：第 1 条核心判断、第 2~6 条支撑信号或证据（每条不超过 60 字）。`,
          );
        }
        const longPoint = scene.bullets.find(
          (bullet) => [...bullet].length > 60,
        );
        if (longPoint) {
          out.push(
            `趋势总结场景 ${scene.id}（summary）有 bullets 超过 60 字："${longPoint.slice(0, 30)}…"，请压缩后重新输出完整 JSON。`,
          );
        }
      }
      const rule = VideoScriptService.STRUCTURED_SCENE_RULES[scene.type];
      if (rule) {
        if (
          scene.bullets.length < rule.min ||
          scene.bullets.length > rule.max
        ) {
          out.push(
            `新闻场景 ${scene.id}（${scene.type}）bullets 共 ${scene.bullets.length} 条，必须是 ${rule.min}~${rule.max} 条，每条格式为"${rule.format}"，按第 18 条字段约定重新输出完整 JSON。`,
          );
        }
        const badFormat = scene.bullets.find(
          (bullet) =>
            bullet.split('|').filter((part) => part.trim()).length <
            rule.fields,
        );
        if (badFormat) {
          out.push(
            `新闻场景 ${scene.id}（${scene.type}）有 bullets 字段不足："${badFormat.slice(0, 30)}…"，每条必须按"${rule.format}"格式填写。`,
          );
        }
      }
      if (
        scene.type === 'article' ||
        scene.type === 'timeline' ||
        scene.type === 'steps' ||
        scene.type === 'flash' ||
        rule
      ) {
        const long = scene.bullets.find((bullet) => [...bullet].length > 60);
        if (long) {
          out.push(
            `新闻场景 ${scene.id}（${scene.type}）有 bullets 超过 60 字："${long.slice(0, 30)}…"，请压缩后重新输出完整 JSON。`,
          );
        }
      }
    }
    return out;
  }

  private parseScriptJson(content: string): {
    title?: unknown;
    scenes?: unknown[];
  } {
    const parsed = this.parseModelJson<{ title?: unknown; scenes?: unknown[] }>(
      content,
    );
    if (!parsed || !Array.isArray(parsed.scenes)) {
      throw new Error('LLM 返回 JSON 缺少 scenes 数组');
    }
    return parsed;
  }

  private normalizeScenes(rawScenes: unknown[]): VideoScene[] {
    return rawScenes
      .map((raw, index): VideoScene => {
        const item = (raw || {}) as Record<string, unknown>;
        const type = SCENE_TYPES.includes(item.type as VideoSceneType)
          ? (item.type as VideoSceneType)
          : 'summary';
        const narration = this.asText(item.narration);
        const bullets = Array.isArray(item.bullets)
          ? item.bullets.map((bullet) => this.asText(bullet)).filter(Boolean)
          : [];
        const sourceId = Number(item.sourceId);

        return {
          id: this.asText(item.id) || `s${String(index + 1).padStart(2, '0')}`,
          type,
          heading: this.asText(item.heading),
          subheading: this.asText(item.subheading) || undefined,
          narration,
          bullets,
          sourceId:
            Number.isInteger(sourceId) && sourceId > 0 ? sourceId : undefined,
          sourceHash: this.hashText(narration),
        };
      })
      .filter((scene) => scene.narration.length > 0);
  }

  private asText(value: unknown): string {
    return typeof value === 'string' ? value.trim() : '';
  }

  private hashText(text: string): string {
    return createHash('sha1').update(text).digest('hex').slice(0, 8);
  }
}
