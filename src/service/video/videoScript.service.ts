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
];

const SUMMARY_INPUT_MAX_LENGTH = 1800;

// 结构化摘要"内容概述"段的最短可用长度，低于此值回退为整体截断
const SUMMARY_OVERVIEW_MIN_LENGTH = 200;

const MAX_SCRIPT_ATTEMPTS = 3;

// 提示词禁止的指代词与承接词，命中说明模型违反了指代规则
export const BANNED_REFERENCE_PATTERN =
  /它|它们|其它|上述|这家|这款|该产品|该工具|该模型|该公司|该项目|该功能|刚才提到|上一条|前面提到|接下来我们看/g;

@Injectable()
export class VideoScriptService {
  private readonly logger = new Logger(VideoScriptService.name);

  /** 本服务所有 LLM 调用使用的模型，由 pipeline 在流程开始时设置 */
  modelType: 'flash' | 'pro' = 'flash';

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
   * P1：取最近 limit 条有中文摘要的 HackNews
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

    // AI 筛选：只保留适合口播讲解的新闻，失败或结果过少时回退为全量
    const filteredIds = await this.filterNewsIds(items);
    let finalItems = filteredIds
      ? items.filter((item) => filteredIds.includes(item.id))
      : items;
    if (finalItems.length < 3) {
      this.logger.warn(
        `AI 筛选后仅剩 ${finalItems.length} 条，回退为全量 ${items.length} 条`,
      );
      finalItems = items;
    }

    const grouped = new Map<string, VideoSourceItem[]>();
    for (const item of finalItems) {
      const key = item.category || '其他';
      const list = grouped.get(key) || [];
      list.push(item);
      grouped.set(key, list);
    }

    const byCategory = [...grouped.entries()].map(([name, list]) => ({
      name,
      items: list,
    }));

    const top = [...finalItems]
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
      .slice(0, 3);

    this.logger.log(
      `取数完成：${finalItems.length}/${items.length} 条新闻，${byCategory.length} 个分类`,
    );

    return { total: finalItems.length, items: finalItems, byCategory, top };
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
      ];
      this.logger.log(`AI 筛选完成：保留 ${ids.length}/${items.length} 条`);
      return ids;
    } catch (error) {
      this.logger.warn(
        `AI 筛选失败，跳过过滤使用全量数据: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
      return items.map((item) => item.id);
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
        ? `\n\n上一次输出违反了指代规则，以下片段包含禁用的指代词或承接词，必须改写为完整名称：\n${violations.join(
            '\n',
          )}\n请修复上述问题，重新输出完整 JSON，结构与字段保持不变。`
        : '';

      const resp = await this.deepSeekService.chatWithSystem({
        system: '你是严谨的中文科技播讲稿编辑，只输出合法 JSON。',
        message: `${VIDEO_SCRIPT_PROMPT}${JSON.stringify(payload)}${feedback}`,
        type: this.modelType,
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
      violations = this.findReferenceViolations(script);

      if (violations.length === 0) {
        break;
      }
      this.logger.warn(
        `第 ${attempt} 次生成命中 ${violations.length} 处指代问题，重试...`,
      );
    }

    if (!script) {
      throw new Error('播讲稿生成失败：未获得有效结果');
    }
    if (violations.length > 0) {
      this.logger.warn(
        `重试 ${MAX_SCRIPT_ATTEMPTS} 次后仍有 ${violations.length} 处指代问题，采用最后一次结果`,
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

        return {
          id: this.asText(item.id) || `s${String(index + 1).padStart(2, '0')}`,
          type,
          heading: this.asText(item.heading),
          subheading: this.asText(item.subheading) || undefined,
          narration,
          bullets,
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
