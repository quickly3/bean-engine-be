import { Injectable, Logger } from '@nestjs/common';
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
      where: { category: HACKNEWS_CATEGORY.AI_APPLICATION },
      // HackerNews 的 id 随提交时间递增，倒序即为最近的新闻
      orderBy: { id: 'desc' },
      take: limit,
    });

    const jobs = [];
    for (const item of news) {
      const job = await this.hackNewsSummaryQueueService.enqueue(item.id);
      jobs.push(job);
      this.logger.log(`摘要任务已入队: job=${job.id}, hackNewsId=${item.id}`);
    }

    this.logger.log(`AI 类新闻摘要任务入队完成，共 ${jobs.length} 条`);
    return { total: news.length, jobs };
  }
}
