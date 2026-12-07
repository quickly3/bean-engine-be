import { Injectable } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { HackNewsSummaryQueueService } from './hacknewsSummaryQueue.service';

/**
 * 服务端队列消费者：定期从 HackNewsSummaryJob 表中取出待执行 job 并处理
 */
@Injectable()
export class HackNewsSummaryQueueWorker {
  private busy = false;

  /** 每个 tick 的并发消费数 */
  private readonly concurrency = 5;

  constructor(private readonly queueService: HackNewsSummaryQueueService) {}

  @Interval(1000)
  async tick() {
    if (this.busy) {
      return;
    }

    this.busy = true;
    try {
      await Promise.allSettled(
        Array.from({ length: this.concurrency }, () => this.processWithRetry()),
      );
    } finally {
      this.busy = false;
    }
  }

  /**
   * 抢占失败（并发抢到同一 job 或队列暂时为空）时重试一次，消除同 tick 空转
   */
  private async processWithRetry(): Promise<void> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const processed = await this.queueService.processNext();
      if (processed) {
        return;
      }
    }
  }
}
