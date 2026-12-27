import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'crypto';
import moment from 'moment';
import { PrismaService } from 'src/prisma/prisma.service';
import { VideoSceneHtmlService } from 'src/service/video/videoSceneHtml.service';
import { resolveTheme } from 'src/service/video/styles/loadTheme';
import { renderSceneHtml } from 'src/service/video/templates/scene.template';
import { VideoScene, VideoSourceItem } from 'src/service/video/video.types';

export interface ScenePageResult {
  id: number;
  date: string;
  /** 是否命中已有生成结果（同一中文摘要内容复用 DB 中的页面） */
  cached: boolean;
  /** 主表标记，恒为 true */
  scenePageGenerated: boolean;
}

/**
 * 单条新闻 AI 日报场景页：根据该条新闻的中文摘要，
 * 复用视频日报 P4 页面画面的 LLM 生成与主题包样式，产出单页 HTML 并存入 DB。
 */
@Injectable()
export class HackNewsScenePageService {
  private readonly logger = new Logger(HackNewsScenePageService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly sceneHtmlService: VideoSceneHtmlService,
    private readonly configService: ConfigService,
  ) {}

  async generateScenePage(hackNewsId: number): Promise<ScenePageResult> {
    const record = await this.prisma.hackNews.findUnique({
      where: { id: hackNewsId },
    });
    if (!record) {
      throw new NotFoundException(`HackerNews 记录 ${hackNewsId} 不存在`);
    }
    const summary = (
      record.summary_cn ||
      record.text_cn ||
      record.content ||
      ''
    ).trim();
    if (!summary) {
      throw new BadRequestException('该新闻还没有中文摘要，请先抓取生成摘要');
    }

    const date = moment().format('YYYY-MM-DD');
    const sceneId = `item-${record.id}`;
    // 摘要内容 hash：摘要未变时直接复用 DB 中已生成的页面
    const sourceHash = createHash('sha1')
      .update(summary)
      .digest('hex')
      .slice(0, 8);

    const existing = await this.prisma.hackNewsScenePage.findUnique({
      where: { hackNewsId },
    });
    if (existing && existing.sourceHash === sourceHash) {
      if (!record.scenePageGenerated) {
        await this.markGenerated(hackNewsId);
      }
      return { id: record.id, date, cached: true, scenePageGenerated: true };
    }

    const scene: VideoScene = {
      id: sceneId,
      type: 'article',
      heading: record.title_cn || record.title || '未命名新闻',
      subheading: record.title || undefined,
      narration: '',
      bullets: [],
      sourceId: record.id,
      sourceHash,
    };
    const item: VideoSourceItem = {
      id: record.id,
      title: record.title || '',
      titleCn: record.title_cn,
      summaryCn: summary,
      url: record.url,
      domain: record.domain,
      category: record.category,
      score: record.score,
    };

    // LLM 生成页面主体，失败时回退固定 article 模板渲染
    let body: string | undefined;
    try {
      body = await this.sceneHtmlService.generateOne(scene, item, date);
    } catch (error) {
      this.logger.warn(
        `场景页主体生成失败，回退模板：${error instanceof Error ? error.message : error}`,
      );
    }

    const html = renderSceneHtml(scene, date, {
      customBody: body,
      themeCss: resolveTheme(
        this.configService.get<string>('video.frameTheme'),
      ).css,
    });

    const data = { sourceHash, html, date };
    if (existing) {
      // 摘要已变化：覆盖更新场景页
      await this.prisma.hackNewsScenePage.update({
        where: { hackNewsId },
        data,
      });
    } else {
      await this.prisma.hackNewsScenePage.create({
        data: { hackNewsId, ...data },
      });
    }
    await this.markGenerated(hackNewsId);
    this.logger.log(`场景页已保存到 DB：HackNews ${hackNewsId}`);

    return { id: record.id, date, cached: false, scenePageGenerated: true };
  }

  /** 读取已生成的场景页完整 HTML */
  async getScenePageHtml(hackNewsId: number): Promise<string> {
    const row = await this.prisma.hackNewsScenePage.findUnique({
      where: { hackNewsId },
    });
    if (!row) {
      throw new NotFoundException(
        `HackerNews ${hackNewsId} 尚未生成 AI 日报场景页`,
      );
    }
    return row.html;
  }

  private async markGenerated(hackNewsId: number): Promise<void> {
    await this.prisma.hackNews.update({
      where: { id: hackNewsId },
      data: { scenePageGenerated: true },
    });
  }
}
