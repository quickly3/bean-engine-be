import { Controller } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { execSync } from 'child_process';
import { SearchService } from 'src/service/search.service';

@ApiTags('spider')
@Controller('spider')
export class SpiderController {
  constructor(private readonly searchService: SearchService) {}
  // @Cron(CronExpression.EVERY_DAY_AT_1AM)
  async dayCron() {
    // eslint-disable-next-line @typescript-eslint/await-thenable
    await this.searchService.crawlLastDay();
    await this.searchService.esClearLast();
  }

  // @Cron(CronExpression.EVERY_WEEK)
  async weekCron() {
    process.chdir('scrapy');
    const spiderNames = ['elastic_cn'];

    const python = 'python3';

    for (const name of spiderNames) {
      const cmd = `${python} -m scrapy crawl ${name}`;
      try {
        // eslint-disable-next-line @typescript-eslint/await-thenable
        await execSync(cmd, { encoding: 'utf-8' });
      } catch (error) {
        console.error(error);
      }
    }
  }
}
