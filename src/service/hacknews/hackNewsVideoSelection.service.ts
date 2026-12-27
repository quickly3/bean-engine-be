import { Injectable, Logger } from '@nestjs/common';
import moment from 'moment';
import { PrismaService } from 'src/prisma/prisma.service';
import { DeepSeekService } from 'src/service/ai/deepseek.service';
import { HACKNEWS_CATEGORY } from 'src/enum/enum';
import { VIDEO_SELECTION_SCORE_PROMPT } from 'src/prompts/video-selection-score.prompt';

/** 单次 LLM 打分的新闻条数，避免单次请求过长 */
const SCORE_BATCH_SIZE = 10;

/** 单期视频最多入选条数，与 videoScript.service 的 MAX_SELECTED_NEWS 保持一致 */
const MAX_SELECTED_NEWS = 15;

export interface VideoSelectionDimension {
  impact: number;
  novelty: number;
  handsOn: number;
  buzz: number;
  story: number;
  chinaRelevance: number;
  [key: string]: number;
}

export interface AnalyzeCandidatesResult {
  date: string;
  total: number;
  /** 已有完整 dimensions 而跳过的条数 */
  skipped: number;
  /** 本次生成/补齐 dimensions 的条数 */
  analyzedNow: number;
  /** 本次失败、下次运行会重试的条数 */
  failed: number;
}

const DIMENSION_KEYS: Array<keyof VideoSelectionDimension> = [
  'impact',
  'novelty',
  'handsOn',
  'buzz',
  'story',
  'chinaRelevance',
];

@Injectable()
export class HackNewsVideoSelectionService {
  private readonly logger = new Logger(HackNewsVideoSelectionService.name);

  /** 正在执行打分的日期（YYYY-MM-DD）→ 任务 Promise，防止重复并发分析 */
  private readonly analyzingTasks = new Map<
    string,
    Promise<AnalyzeCandidatesResult>
  >();

  constructor(
    private readonly prisma: PrismaService,
    private readonly deepSeekService: DeepSeekService,
  ) {}

  /**
   * 查询某天的候选新闻与打分结果；未分析完时后台触发打分（fire-and-forget）
   */
  async listCandidates(dateStr?: string) {
    const date = this.normalizeDate(dateStr);
    const reportDate = this.toDbDate(date);

    const candidates = await this.findCandidates(date);
    const analyses = await this.prisma.hackNewsVideoAnalysis.findMany({
      where: { reportDate },
    });
    const analysisMap = new Map(analyses.map((a) => [a.hackNewsId, a]));

    // 缺少分析记录或 dimensions 未生成/不完整的候选都需要补齐
    const missing = candidates.filter(
      (c) => !this.hasValidDimensions(analysisMap.get(c.id)?.dimensions),
    ).length;
    const isAnalyzing = this.analyzingTasks.has(date);
    if (missing > 0 && !isAnalyzing) {
      // 后台执行：接口立即返回，前端通过 analyzing 标记轮询刷新
      void this.analyzeCandidates(date).catch((error) => {
        this.logger.warn(
          `选题打分执行失败 date=${date}: ${
            error instanceof Error ? error.message : 'unknown error'
          }`,
        );
      });
    }

    const items = candidates.map((c) => {
      const a = analysisMap.get(c.id);
      return {
        id: c.id,
        title: c.title,
        title_cn: c.title_cn,
        url: c.url,
        domain: c.domain,
        score: c.score,
        summary_cn: c.summary_cn,
        totalScore: a?.totalScore ?? null,
        dimensions: (a?.dimensions as unknown as VideoSelectionDimension) ?? null,
        reason: a?.reason ?? null,
        hook: a?.hook ?? null,
        selected: a?.selected ?? false,
      };
    });

    items.sort((a, b) => {
      // 已分析的按总分倒序，未分析的排最后
      if (a.totalScore == null && b.totalScore == null) {
        return (b.score ?? 0) - (a.score ?? 0);
      }
      if (a.totalScore == null) return 1;
      if (b.totalScore == null) return -1;
      return b.totalScore - a.totalScore;
    });

    const analyzed = items.filter((i) => i.totalScore != null).length;

    return {
      date,
      total: items.length,
      analyzed,
      analyzing: isAnalyzing || missing > 0,
      items,
    };
  }

  /**
   * 保存人工终选名单：先清空该日期的 selected，再写入传入的 ids（超过上限截断）
   */
  async saveSelection(dateStr: string | undefined, ids: number[]) {
    const date = this.normalizeDate(dateStr);
    const reportDate = this.toDbDate(date);

    const validIds = [...new Set(ids.map((id) => Number(id)))].filter((id) =>
      Number.isInteger(id),
    );
    if (validIds.length > MAX_SELECTED_NEWS) {
      this.logger.warn(
        `终选名单 ${validIds.length} 条超过上限，截断到 ${MAX_SELECTED_NEWS} 条`,
      );
      validIds.length = MAX_SELECTED_NEWS;
    }

    const [, updated] = await this.prisma.$transaction([
      this.prisma.hackNewsVideoAnalysis.updateMany({
        where: { reportDate },
        data: { selected: false },
      }),
      this.prisma.hackNewsVideoAnalysis.updateMany({
        where: { reportDate, hackNewsId: { in: validIds } },
        data: { selected: true },
      }),
    ]);

    const selectedCount = await this.prisma.hackNewsVideoAnalysis.count({
      where: { reportDate, selected: true },
    });

    return {
      date,
      requested: ids.length,
      saved: updated.count,
      selectedCount,
      truncated: ids.length > MAX_SELECTED_NEWS,
    };
  }

  /**
   * 对某天缺少分析记录或缺少 dimensions 的候选新闻批量调用 LLM 打分并落库。
   * - 已有完整 dimensions 的条目直接跳过，不重复调用 LLM；
   * - 同一天正在执行的任务会复用同一个 Promise，避免并发重复生成；
   * - 已有分析记录但 dimensions 缺失时只补齐 dimensions，不覆盖已有总分/理由/钩子/终选状态。
   */
  async analyzeCandidates(
    dateStr?: string,
  ): Promise<AnalyzeCandidatesResult> {
    const date = this.normalizeDate(dateStr);
    const running = this.analyzingTasks.get(date);
    if (running) {
      this.logger.log(`date=${date} 的 dimensions 生成任务正在执行，复用进行中的任务`);
      return running;
    }

    const task = (async () => {
      try {
        return await this.runAnalyzeCandidates(date);
      } finally {
        this.analyzingTasks.delete(date);
      }
    })();
    this.analyzingTasks.set(date, task);
    return task;
  }

  private async runAnalyzeCandidates(
    date: string,
  ): Promise<AnalyzeCandidatesResult> {
    const candidates = await this.findCandidates(date);
    const existing = await this.prisma.hackNewsVideoAnalysis.findMany({
      where: { reportDate: this.toDbDate(date) },
      select: { hackNewsId: true, dimensions: true },
    });
    const existingMap = new Map(existing.map((e) => [e.hackNewsId, e]));
    const pending = candidates.filter(
      (c) => !this.hasValidDimensions(existingMap.get(c.id)?.dimensions),
    );
    const skipped = candidates.length - pending.length;

    if (pending.length === 0) {
      this.logger.log(
        `dimensions 已齐全 date=${date}：${candidates.length} 条候选全部跳过`,
      );
      return {
        date,
        total: candidates.length,
        skipped,
        analyzedNow: 0,
        failed: 0,
      };
    }

    this.logger.log(
      `开始生成 dimensions date=${date}：待处理 ${pending.length}/${candidates.length} 条，已有 dimensions 跳过 ${skipped} 条`,
    );

    let analyzedNow = 0;
    let failed = 0;
    for (let i = 0; i < pending.length; i += SCORE_BATCH_SIZE) {
      const batch = pending.slice(i, i + SCORE_BATCH_SIZE);
      try {
        const results = await this.scoreBatch(batch);
        // 只统计属于本批次的结果，忽略模型返回的多余/幻觉 id
        const batchIds = new Set(batch.map((b) => b.id));
        const validResults = results.filter((r) => {
          if (!batchIds.has(r.id) || !r.dimensions) {
            return false;
          }
          // 已有分析记录的条目只需要 dimensions，不强制要求模型返回 totalScore
          return existingMap.has(r.id) || r.totalScore != null;
        });
        for (const result of validResults) {
          const item = batch.find((b) => b.id === result.id)!;
          const existed = existingMap.has(item.id);
          const dimensions = result.dimensions!;
          const scoreFields = {
            totalScore: Math.max(
              0,
              Math.min(100, Math.round(result.totalScore ?? 0)),
            ),
            dimensions,
            reason: result.reason ?? null,
            hook: result.hook ?? null,
          };
          await this.prisma.hackNewsVideoAnalysis.upsert({
            where: {
              hackNewsId_reportDate: {
                hackNewsId: item.id,
                reportDate: this.toDbDate(date),
              },
            },
            create: {
              hackNewsId: item.id,
              reportDate: this.toDbDate(date),
              ...scoreFields,
            },
            // 已有记录只补 dimensions，保留原总分/理由/钩子与人工终选状态
            update: existed ? { dimensions } : scoreFields,
          });
          analyzedNow++;
        }
        // 批内没解析出有效 dimensions 的条目计为失败，下次运行会重试
        failed += batch.length - validResults.length;
      } catch (error) {
        failed += batch.length;
        this.logger.warn(
          `dimensions 批次失败 offset=${i}: ${
            error instanceof Error ? error.message : 'unknown error'
          }`,
        );
      }
    }

    this.logger.log(
      `生成 dimensions 完成 date=${date}：成功 ${analyzedNow} 条，跳过 ${skipped} 条，失败 ${failed} 条`,
    );
    return {
      date,
      total: candidates.length,
      skipped,
      analyzedNow,
      failed,
    };
  }

  /** 按视频流水线 P1 相同口径取候选：昨日有中文摘要的 AI 应用类新闻 */
  private async findCandidates(date: string) {
    const day = moment(date, 'YYYY-MM-DD');
    return this.prisma.hackNews.findMany({
      where: {
        summary_cn: { not: null },
        category: HACKNEWS_CATEGORY.AI_APPLICATION,
        createdAt: {
          gte: day.startOf('day').toDate(),
          lte: day.endOf('day').toDate(),
        },
      },
      select: {
        id: true,
        title: true,
        title_cn: true,
        summary_cn: true,
        url: true,
        domain: true,
        score: true,
      },
      orderBy: { id: 'desc' },
    });
  }

  /** 单批打分：调用 LLM 并解析 JSON 数组结果 */
  private async scoreBatch(
    batch: Array<{ id: number; title: string | null; title_cn: string | null; summary_cn: string | null }>,
  ): Promise<
    Array<{ id: number; totalScore?: number; dimensions?: VideoSelectionDimension; reason?: string; hook?: string }>
  > {
    const payload = batch.map((item) => ({
      id: item.id,
      title_cn: item.title_cn || item.title,
      summary_cn: item.summary_cn,
    }));

    const resp = await this.deepSeekService.chatWithSystem({
      system: '你是严谨的视频选题分析师，只输出合法 JSON 数组。',
      message: `${VIDEO_SELECTION_SCORE_PROMPT}${JSON.stringify(payload)}`,
      type: 'flash',
      thinking: { type: 'disabled' },
      label: '选题吸引力打分',
    });

    const parsed = this.parseModelJson<
      Array<{ id?: unknown; totalScore?: unknown; dimensions?: unknown; reason?: unknown; hook?: unknown }>
    >(resp);

    if (!Array.isArray(parsed)) {
      throw new Error('打分结果不是 JSON 数组');
    }

    return parsed
      .filter((r) => r && Number.isInteger(Number(r.id)))
      .map((r) => ({
        id: Number(r.id),
        totalScore: typeof r.totalScore === 'number' ? r.totalScore : Number(r.totalScore) || undefined,
        dimensions: this.normalizeDimensions(r.dimensions),
        reason: typeof r.reason === 'string' ? r.reason : undefined,
        hook: typeof r.hook === 'string' ? r.hook : undefined,
      }));
  }

  private normalizeDimensions(raw: unknown): VideoSelectionDimension | undefined {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
    const obj = raw as Record<string, unknown>;
    const hasNumericDimension = DIMENSION_KEYS.some(
      (key) =>
        typeof obj[key] === 'number' && Number.isFinite(obj[key] as number),
    );
    if (!hasNumericDimension) return undefined;
    const pick = (v: unknown) =>
      typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : 0;
    return {
      impact: pick(obj.impact),
      novelty: pick(obj.novelty),
      handsOn: pick(obj.handsOn),
      buzz: pick(obj.buzz),
      story: pick(obj.story),
      chinaRelevance: pick(obj.chinaRelevance),
    };
  }

  /** 判断落库的 dimensions 是否已包含全部六个有效数值维度 */
  private hasValidDimensions(raw: unknown): boolean {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
    const obj = raw as Record<string, unknown>;
    return DIMENSION_KEYS.every(
      (key) =>
        typeof obj[key] === 'number' && Number.isFinite(obj[key] as number),
    );
  }

  /** 视频日期（默认当天）对应的候选新闻/打分 reportDate（前一天） */
  getReportDateForVideoDate(videoDate?: string): string {
    const base =
      videoDate && moment(videoDate, 'YYYY-MM-DD', true).isValid()
        ? moment(videoDate, 'YYYY-MM-DD')
        : moment();
    return base.subtract(1, 'day').format('YYYY-MM-DD');
  }

  /**
   * 摘要阶段合并打分：把生成中文摘要时同一次 LLM 调用产出的选题评分落库。
   * reportDate 取新闻 createdAt 的本地日期（与流水线候选口径一致）；
   * 仅在该新闻尚无同日分析记录时创建，不覆盖已有人工终选或打分结果；
   * 评分字段不完整时跳过，由 P0 维度打分兜底补齐。
   */
  async saveSelectionFromSummary(params: {
    hackNewsId: number;
    createdAt: Date;
    totalScore?: unknown;
    dimensions?: unknown;
    reason?: unknown;
    hook?: unknown;
  }): Promise<{ created: boolean; reason: string }> {
    const dimensions = this.normalizeDimensions(params.dimensions);
    const totalScore =
      typeof params.totalScore === 'number' &&
      Number.isFinite(params.totalScore)
        ? Math.max(0, Math.min(100, Math.round(params.totalScore)))
        : undefined;
    if (!dimensions || totalScore === undefined) {
      return { created: false, reason: '评分字段不完整' };
    }

    const reportDate = this.toDbDate(
      moment(params.createdAt).format('YYYY-MM-DD'),
    );
    const existing = await this.prisma.hackNewsVideoAnalysis.findUnique({
      where: {
        hackNewsId_reportDate: { hackNewsId: params.hackNewsId, reportDate },
      },
      select: { id: true },
    });
    if (existing) {
      return { created: false, reason: '已存在分析记录' };
    }

    await this.prisma.hackNewsVideoAnalysis.create({
      data: {
        hackNewsId: params.hackNewsId,
        reportDate,
        totalScore,
        dimensions,
        reason: typeof params.reason === 'string' ? params.reason : null,
        hook: typeof params.hook === 'string' ? params.hook : null,
      },
    });
    return { created: true, reason: 'created' };
  }

  /** 容错解析模型输出：剥代码块、提取首尾大括号 */
  private parseModelJson<T>(text: string): T {
    let content = (text || '').trim();
    content = content.replace(/```(?:json)?/gi, '').trim();
    const first = Math.min(
      ...['[', '{'].map((c) => {
        const idx = content.indexOf(c);
        return idx === -1 ? Number.MAX_SAFE_INTEGER : idx;
      }),
    );
    const last = Math.max(content.lastIndexOf(']'), content.lastIndexOf('}'));
    if (first === Number.MAX_SAFE_INTEGER || last === -1) {
      throw new Error('打分结果中没有 JSON 结构');
    }
    return JSON.parse(content.slice(first, last + 1)) as T;
  }

  /** 归一化日期参数，缺省为昨天 */
  private normalizeDate(dateStr?: string): string {
    if (dateStr && moment(dateStr, 'YYYY-MM-DD', true).isValid()) {
      return moment(dateStr, 'YYYY-MM-DD').format('YYYY-MM-DD');
    }
    return moment().subtract(1, 'day').format('YYYY-MM-DD');
  }

  /** Prisma @db.Date 统一存 UTC 零点，读写保持同一口径 */
  private toDbDate(dateStr: string): Date {
    return new Date(`${dateStr}T00:00:00.000Z`);
  }
}
