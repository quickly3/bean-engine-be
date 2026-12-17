import { Injectable, Logger } from '@nestjs/common';
import moment from 'moment';
import { PrismaService } from 'src/prisma/prisma.service';
import { HACKNEWS_CATEGORY } from 'src/enum/enum';
import { HackNewsSummaryQueueService } from 'src/service/hacknewsSummaryQueue.service';

@Injectable()
export class HackNewsSummaryBatchService {
  private readonly logger = new Logger(HackNewsSummaryBatchService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly hackNewsSummaryQueueService: HackNewsSummaryQueueService,
  ) {}

  /**
   * 取最近的 AI 类新闻，逐条调用摘要队列入队，交给 worker 做正文抓取与摘要提取
   * @param limit 入队条数，默认 20
   */
  async enqueueLatestAiNews(limit = 20) {
    const news = await this.prisma.hackNews.findMany({
      select: { id: true, title: true, title_cn: true, url: true },
      where: {
        category: HACKNEWS_CATEGORY.AI_APPLICATION,
        url: {
          not: null,
        },
      },
      // HackerNews 的 id 随提交时间递增，倒序即为最近的新闻
      orderBy: { id: 'desc' },
      take: limit,
    });

    const jobs = await this.hackNewsSummaryQueueService.enqueueMany(
      news.map((item) => item.id),
    );
    for (const job of jobs) {
      this.logger.log(
        `摘要任务已入队: job=${job.id}, hackNewsId=${job.hackNewsId}`,
      );
    }

    this.logger.log(`AI 类新闻摘要任务入队完成，共 ${jobs.length} 条`);
    return { total: news.length, jobs };
  }

  /**
   * 把昨天所有缺少中文摘要（summary_cn 为空）的 AI 类新闻入队
   */
  async enqueueYesterdayAiWithoutSummary() {
    const yesterday = moment().subtract(1, 'day');

    const news = await this.prisma.hackNews.findMany({
      select: { id: true },
      where: {
        category: HACKNEWS_CATEGORY.DEV_TOOLS_ECOSYSTEM,
        createdAt: {
          gte: yesterday.startOf('day').toDate(),
          lte: yesterday.endOf('day').toDate(),
        },
        url: {
          not: null,
        },
        OR: [{ summary_cn: null }, { summary_cn: '' }],
      },
      // HackerNews 的 id 随提交时间递增，正序即按时间先后入队
      orderBy: { id: 'asc' },
    });

    const total = news.length;
    console.log(`昨日待摘要 AI 类新闻共 ${total} 条`);

    await this.hackNewsSummaryQueueService.enqueueMany(
      news.map((item) => item.id),
    );

    this.logger.log(`昨日待摘要 AI 类新闻入队完成，共 ${total} 条`);
    // return { total, jobs };
  }
}
