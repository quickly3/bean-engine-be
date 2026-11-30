import { Injectable, Logger } from '@nestjs/common';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { PrismaService } from 'src/prisma/prisma.service';
import { DeepSeekService } from 'src/service/ai/deepseek.service';
import { VIDEO_SCRIPT_PROMPT } from 'src/prompts/video-script.prompt';
import {
  VideoScene,
  VideoSceneType,
  VideoScript,
  VideoSource,
  VideoSourceItem,
} from './video.types';
import { HACKNEWS_CATEGORY } from 'src/enum/enum';

const SCENE_TYPES: VideoSceneType[] = [
  'title',
  'bullets',
  'list',
  'article',
  'summary',
  'outro',
];

const SUMMARY_INPUT_MAX_LENGTH = 300;

@Injectable()
export class VideoScriptService {
  private readonly logger = new Logger(VideoScriptService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly deepSeekService: DeepSeekService,
  ) {}

  /**
   * P1：取最近 limit 条有中文摘要的 HackNews
   */
  async fetchSource(limit = 20): Promise<VideoSource> {
    // category:AI
    const rows = await this.prisma.hackNews.findMany({
      where: {
        summary_cn: { not: null },
        category: HACKNEWS_CATEGORY.AI_APPLICATION,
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
      take: limit,
    });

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

    const grouped = new Map<string, VideoSourceItem[]>();
    for (const item of items) {
      const key = item.category || '其他';
      const list = grouped.get(key) || [];
      list.push(item);
      grouped.set(key, list);
    }

    const byCategory = [...grouped.entries()].map(([name, list]) => ({
      name,
      items: list,
    }));

    const top = [...items]
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
      .slice(0, 3);

    this.logger.log(
      `取数完成：${items.length} 条新闻，${byCategory.length} 个分类`,
    );

    return { total: items.length, items, byCategory, top };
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
        summary: item.summaryCn.slice(0, SUMMARY_INPUT_MAX_LENGTH),
        category: item.category,
        domain: item.domain,
        score: item.score,
      })),
      top: source.top.map((item) => ({
        title: item.titleCn || item.title,
        summary: item.summaryCn.slice(0, SUMMARY_INPUT_MAX_LENGTH),
      })),
    };

    this.logger.log('开始生成播讲稿...');
    const resp = await this.deepSeekService.chatWithSystem({
      system: '你是严谨的中文科技播讲稿编辑，只输出合法 JSON。',
      message: `${VIDEO_SCRIPT_PROMPT}${JSON.stringify(payload)}`,
      type: 'pro',
    });

    const parsed = this.parseScriptJson(resp);
    const scenes = this.normalizeScenes(parsed.scenes);
    if (scenes.length < 3) {
      throw new Error(`分镜数量不足：仅解析到 ${scenes.length} 个场景`);
    }

    const script: VideoScript = {
      date,
      title: this.asText(parsed.title) || `Hacknews AI日报 · ${date}`,
      scenes,
    };

    fs.writeFileSync(
      path.join(workdir, 'script.json'),
      JSON.stringify(script, null, 2),
      'utf-8',
    );
    this.logger.log(`播讲稿生成完成：${scenes.length} 个场景`);
    return script;
  }

  private parseScriptJson(content: string): {
    title?: unknown;
    scenes?: unknown[];
  } {
    const cleaned = content
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start === -1 || end === -1 || end <= start) {
      throw new Error('LLM 返回内容中未找到 JSON 对象');
    }

    const parsed = JSON.parse(cleaned.slice(start, end + 1)) as {
      title?: unknown;
      scenes?: unknown[];
    };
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
