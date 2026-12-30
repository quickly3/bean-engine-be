import { Command, CommandRunner, Option } from 'nest-commander';
import { HackerNewsService } from 'src/service/hackerNews.service';
import { HacknewsAgentService } from 'src/service/agent/hacknewsAgent.service';
import { HackNewsSummaryQueueService } from 'src/service/hacknewsSummaryQueue.service';
import { HackNewsSummaryBatchService } from 'src/service/hacknews/hackNewsSummaryBatch.service';
import { exit } from 'process';

@Command({
  name: 'hacknews',
  description:
    'HackerNews 相关命令入口。使用 `npm run cli -- hacknews --help` 查看帮助，使用 `npm run cli -- hacknews -c <command>` 执行具体子命令。',
})
export class HacknewsCommand extends CommandRunner {
  constructor(
    private readonly hackerNewsService: HackerNewsService,
    private readonly hacknewsAgentService: HacknewsAgentService,
    private readonly hackNewsSummaryQueueService: HackNewsSummaryQueueService,
    private readonly hackNewsSummaryBatchService: HackNewsSummaryBatchService,
  ) {
    super();
  }

  async run(_passedParam: string[], options?: any): Promise<void> {
    void _passedParam;

    if (!options?.command) {
      this.printRuntimeGuide();
      return;
    }

    try {
      switch (options.command) {
        // npm run cli -- hacknews -- -c aiDailyReport [--date 2026-07-19]
        case 'aiDailyReport':
          await this.aiDailyReport(options.date);
          break;
        // npm run cli -- hacknews -- -c aiDailyReportMd [--date 2026-07-19]
        case 'aiDailyReportMd':
          await this.aiDailyReportMd(options.date);
          break;
        // yarn cli hacknews -c newsDailyReportMd
        case 'newsDailyReportMd':
          await this.newsDailyReportMd(options.date);
          break;
        // yarn cli hacknews -c hackNewsDailyReportMd
        case 'hackNewsDailyReportMd':
          await this.hackNewsDailyReportMd(options.date);
          break;
        // npm run cli -- hacknews -- -c agent [--goal "抓取最新新闻并生成今日日报"]
        case 'agent':
          await this.agent(options.goal);
          break;
        // npm run cli -- hacknews -- -c summarizeEnqueue --id 12345678
        case 'summarizeEnqueue':
          await this.summarizeEnqueue(options.id);
          break;
        // yarn cli hacknews -c summarizeLatestAi
        case 'summarizeLatestAi':
          await this.summarizeLatestAi();
          break;
        // yarn cli hacknews -c summarizeYesterdayAi
        case 'summarizeYesterdayAi':
          await this.summarizeYesterdayAi();
          break;
        // npm run cli -- hacknews -- -c summarizeWorker
        case 'summarizeWorker':
          await this.summarizeWorker();
          break;
        // npm run cli -- hacknews -- -c backfillDomain
        case 'backfillDomain':
          await this.backfillDomain();
          break;

        // npm run cli -- hacknews -- -c crawlInitHacknews
        case 'crawlInitHacknews':
          await this.crawlInitHacknews();
          break;
        // npm run cli -- hacknews -- -c initHacknews
        case 'initHacknews':
          await this.initHacknews();
          break;

        default:
          console.log(`未找到子命令: ${options.command}`);
          this.printRuntimeGuide();
          break;
      }
    } catch (error) {
      console.error('执行子命令时发生错误:', error);
      exit(1);
    }
  }

  @Option({
    flags: '-c, --command [command]',
    description: '要执行的子命令，例如 aiDailyReport',
  })
  getSubCommand(val: string): string {
    return val;
  }

  @Option({
    flags: '--date [date]',
    description: '报告日期，格式 YYYY-MM-DD。不传则使用当天日期',
  })
  getDate(val: string): string {
    return val;
  }

  @Option({
    flags: '--id [id]',
    description: 'HackerNews 记录 ID，用于 summarizeEnqueue 入队摘要任务',
  })
  getId(val: string): string {
    return val;
  }

  @Option({
    flags: '--goal [goal]',
    description:
      'agent 任务目标描述，例如 "抓取最新新闻并生成今日 AI 日报"。不传则使用默认目标',
  })
  getGoal(val: string): string {
    return val;
  }

  private printRuntimeGuide() {
    console.log('HacknewsCommand 运行说明:');
    console.log(
      'for linux npm run cli hacknews -- -c <command> [--date <date>]',
    );
    console.log(
      'for windows  npm run cli -- hacknews -- -c <command> [--date <date>]',
    );
    console.log('');
    console.log('可用子命令:');

    for (const item of this.getCommandDescriptions()) {
      console.log(`  ${item.name.padEnd(20, ' ')}${item.description}`);
    }

    console.log('');
    console.log('示例:');
    console.log('  npm run cli -- hacknews -- -c aiDailyReport');
    console.log(
      '  npm run cli -- hacknews -- -c aiDailyReport --date 2026-07-19',
    );
    console.log('  npm run cli -- hacknews -- -c aiDailyReportMd');
    console.log(
      '  npm run cli -- hacknews -- -c aiDailyReportMd --date 2026-07-19',
    );
    console.log('  npm run cli -- hacknews -- -c newsDailyReportMd');
    console.log(
      '  npm run cli -- hacknews -- -c newsDailyReportMd --date 2026-07-19',
    );
    console.log('  npm run cli -- hacknews -- -c hackNewsDailyReportMd');
    console.log(
      '  npm run cli -- hacknews -- -c hackNewsDailyReportMd --date 2026-07-19',
    );
    console.log('  npm run cli -- hacknews -- -c agent');
    console.log(
      '  npm run cli -- hacknews -- -c agent --goal "抓取最新新闻并生成今日 AI 日报"',
    );
    console.log(
      '  npm run cli -- hacknews -- -c summarizeEnqueue --id 12345678',
    );
    console.log('  yarn cli hacknews -c summarizeLatestAi');
    console.log('  yarn cli hacknews -c summarizeYesterdayAi');
    console.log('  npm run cli -- hacknews -- -c summarizeWorker');
    console.log('  npm run cli -- hacknews -- -c backfillDomain');
  }

  private getCommandDescriptions() {
    return [
      {
        name: 'aiDailyReport',
        description:
          '生成 HackerNews AI 相关每日报告（JSON），可通过 --date 指定日期（默认当天）',
      },
      {
        name: 'aiDailyReportMd',
        description:
          '生成 HackerNews AI 相关每日报告（Markdown 文件），可通过 --date 指定日期（默认当天）',
      },
      {
        name: 'newsDailyReportMd',
        description:
          '生成 HackerNews 全量新闻每日精选报告（Markdown 文件），面向开发者和 AI 爱好者，可通过 --date 指定日期（默认当天）',
      },
      {
        name: 'hackNewsDailyReportMd',
        description:
          '生成 HackNews 技术日报（Markdown 文件），突出专业性，不含娱乐化表达，可通过 --date 指定日期（默认昨天）',
      },
      {
        name: 'agent',
        description:
          '智能体模式：由 LLM 自主决策执行抓取/翻译/分类/日报全流程，可通过 --goal 指定任务目标',
      },
      {
        name: 'summarizeEnqueue',
        description:
          '把指定 HackerNews 记录的摘要任务写入队列，可通过 --id 指定记录 ID',
      },
      {
        name: 'summarizeLatestAi',
        description: '把最近 20 条 AI 类 HackerNews 新闻的摘要任务批量入队',
      },
      {
        name: 'summarizeYesterdayAi',
        description:
          '把昨天所有缺少中文摘要的 AI 类 HackerNews 新闻的摘要任务批量入队',
      },
      {
        name: 'summarizeWorker',
        description: '启动摘要任务队列 worker，持续消费队列中的 job',
      },
      {
        name: 'backfillDomain',
        description:
          '回填历史 HackNews 记录的 domain 字段（从 url 解析 hostname），可重复执行',
      },
    ];
  }

  private async aiDailyReport(date?: string) {
    const report = await this.hackerNewsService.generateAiDailyReport(date);
    console.log(JSON.stringify(report, null, 2));
  }

  private async aiDailyReportMd(date?: string) {
    const result = await this.hackerNewsService.generateAiDailyReportMd(date);
    console.log(`\n报告日期: ${result.date}`);
    console.log(`新闻数量: ${result.total}`);
    console.log(`文件路径: ${result.filePath}`);
  }

  private async newsDailyReportMd(date?: string) {
    const result = await this.hackerNewsService.generateNewsDailyReportMd(date);
    console.log(`\n报告日期: ${result.date}`);
    console.log(`新闻数量: ${result.total}`);
    console.log(`文件路径: ${result.filePath}`);
  }

  private async hackNewsDailyReportMd(date?: string) {
    const result =
      await this.hackerNewsService.generateHackNewsDailyReportMd(date);
    console.log(`\n报告日期: ${result.date}`);
    console.log(`新闻数量: ${result.total}`);
    console.log(`文件路径: ${result.filePath}`);
  }

  /**
   * 把 HackerNews 摘要任务写入队列
   * @param id HackerNews 记录 ID
   */
  private async summarizeEnqueue(id?: string) {
    const hackNewsId = Number(id);
    if (!id || Number.isNaN(hackNewsId)) {
      console.log(
        '请通过 --id 指定 HackerNews 记录 ID，例如: npm run cli -- hacknews -- -c summarizeEnqueue --id 12345678',
      );
      return;
    }

    const job = await this.hackNewsSummaryQueueService.enqueue(hackNewsId);
    console.log(`任务已入队: job=${job.id}, hackNewsId=${job.hackNewsId}`);
  }

  /**
   * 把最近 20 条 AI 类 HackerNews 新闻的摘要任务批量入队
   */
  private async summarizeLatestAi() {
    const result = await this.hackNewsSummaryBatchService.enqueueLatestAiNews();
    console.log(`AI 类新闻摘要任务入队完成，共 ${result.total} 条`);
    for (const job of result.jobs) {
      console.log(`  job=${job.id}, hackNewsId=${job.hackNewsId}`);
    }
  }

  /**
   * 把昨天所有缺少中文摘要的 AI 类 HackerNews 新闻的摘要任务批量入队
   */
  private async summarizeYesterdayAi() {
    await this.hackNewsSummaryBatchService.enqueueYesterdayAiWithoutSummary();
  }

  /**
   * 启动队列 worker，持续消费待执行 job（Ctrl+C 退出）
   */
  private async summarizeWorker() {
    console.log('HackNews 摘要任务队列 worker 已启动（Ctrl+C 退出）');

    let stopping = false;
    process.once('SIGINT', () => {
      stopping = true;
    });

    while (!stopping) {
      const processed = await this.hackNewsSummaryQueueService.processNext();
      if (!processed) {
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
    }

    console.log('HackNews 摘要任务队列 worker 已停止');
  }

  /**
   * 回填历史 HackNews 记录的 domain 字段
   */
  private async backfillDomain() {
    const result = await this.hackerNewsService.backfillDomain();
    console.log(JSON.stringify(result, null, 2));
  }

  /**
   * 智能体模式：由 LLM 自主决策执行 HackerNews 全流程任务
   * @param goal 任务目标描述，不传则使用默认目标（抓取->翻译->分类->日报）
   */
  private async agent(goal?: string) {
    const target =
      goal ||
      '执行 HackerNews 全流程：抓取最新新闻入库，翻译为中文，完成分类打标，并生成昨天的 AI 每日报告';

    const result = await this.hacknewsAgentService.run(target);

    console.log('\n========== Agent 执行轨迹 ==========');
    result.steps.forEach((step, i) => {
      console.log(`\n[Step ${i + 1}] ${step.action}`);
      console.log(`  Thought: ${step.thought}`);
      console.log(`  Observation: ${step.observation}`);
    });
    console.log('\n========== Agent 最终结论 ==========');
    console.log(result.finalAnswer);
  }

  /**
   * 初始化 HackerNews 数据库，抓取最新新闻入库，翻译为中文，完成分类打标
   */
  private async crawlInitHacknews() {
    await this.hackerNewsService.crawlInitHacknews();
  }

  private async initHacknews() {
    await this.hackerNewsService.initLastHacknews();
  }
}
