import { Command, CommandRunner, Option } from 'nest-commander';
import { exit } from 'process';
import { VideoScriptService } from 'src/service/video/videoScript.service';
import { VideoStageService } from 'src/service/video/videoStage.service';

@Command({
  name: 'video:daily',
  description:
    '生成 AI 日报讲解视频，或分步调试各阶段。使用 `yarn cli video:daily --help` 查看帮助，使用 `yarn cli video:daily -c <command>` 执行子命令；不传 -c 时执行全流程，可用 --from 从指定阶段开始。',
})
export class VideoDailyCommand extends CommandRunner {
  constructor(
    private readonly videoStageService: VideoStageService,
    private readonly videoScriptService: VideoScriptService,
  ) {
    super();
  }

  async run(_passedParam: string[], options?: any): Promise<void> {
    void _passedParam;

    try {
      switch (options?.command) {
        // 不传 -c：保持原有行为，执行全流程
        // yarn cli video:daily
        // # 从配音阶段开始，跑后续 配音 → 画面截图 → 封面 → 合成质检
        // yarn cli video:daily --date 2026-12-17 --from audio

        // # 也可以用阶段序号（此处 5 = audio，阶段依次为 dimensions/fetch/script/art/audio/frames/cover/compose）
        // yarn cli video:daily --from 5

        // # Windows
        // npm run cli -- video:daily --date 2026-12-17 --from audio
        case undefined:
        case 'all':
          await this.videoStageService.runAll(
            options?.date,
            options?.thinking,
            options?.from,
          );
          break;
        // yarn cli video:daily -c dimensions [--date 2026-12-27]
        case 'dimensions':
          await this.videoStageService.generateDimensions(options?.date);
          break;
        // yarn cli video:daily -c fetchRaw [--date 2026-12-01]
        case 'fetchRaw':
          await this.videoScriptService.fetchSourceRaw(true);
          break;
        // yarn cli video:daily -c fetch
        case 'fetch':
          await this.videoStageService.fetchSource(options?.date);
          break;
        // yarn cli video:daily -c script [--date 2026-12-01]
        case 'script':
          await this.videoStageService.buildScript(options?.date);
          break;
        // yarn cli video:daily -c segment [--date 2026-12-01] [--scene s01]
        // yarn cli video:daily -c segment -s s01
        case 'segment':
          await this.videoStageService.debugSegmentation(
            options?.date,
            options?.scene,
          );
          break;
        // yarn cli video:daily -c audio [--date 2026-12-01] [--scene s01]
        // yarn cli video:daily -c audio -s s01
        case 'audio':
          await this.videoStageService.synthesize(
            options?.date,
            options?.scene,
          );
          break;
        // yarn cli video:daily -c art [--date 2026-12-01]
        case 'art':
          await this.videoStageService.generateSceneHtml(options?.date);
          break;
        // yarn cli video:daily -c frames [--date 2026-12-01] [--scene s01]
        case 'frames':
          await this.videoStageService.renderFrames(
            options?.date,
            options?.scene,
          );
          break;
        // yarn cli video:daily -c cover [--date 2026-12-01]
        case 'cover':
          await this.videoStageService.renderCover(options?.date);
          break;
        // yarn cli video:daily -c compose [--date 2026-12-01]
        case 'compose':
          await this.videoStageService.compose(options?.date);
          break;
        // yarn cli video:daily -c bilibili [--date 2026-12-01]
        case 'bilibili':
          await this.videoStageService.generateBilibiliDesc(options?.date);
          break;
        // yarn cli video:daily -c bilibiliCover [--date 2026-12-01]
        case 'bilibiliCover':
          await this.videoStageService.renderBilibiliCover(options?.date);
          break;
        case 'help':
          this.printRuntimeGuide();
          break;
        default:
          console.log(`未找到子命令: ${options.command}`);
          this.printRuntimeGuide();
          break;
      }
    } catch (error) {
      console.error('执行子命令失败:', error);
      exit(1);
    }
  }

  @Option({
    flags: '-c, --command [command]',
    description: '要执行的子命令，例如 segment',
  })
  getSubCommand(val: string): string {
    return val;
  }

  @Option({
    flags: '--date [date]',
    description:
      '视频日期，格式 YYYY-MM-DD，不传则使用昨天日期（日报讲前一天的新闻）',
  })
  getDate(val: string): string {
    return val;
  }

  @Option({
    flags: '--thinking',
    description: '开启 AI thinking 模式（全流程默认开启）',
  })
  getThinking(val: boolean): boolean {
    return val === true;
  }

  @Option({
    flags: '-s, --scene [scene]',
    description:
      '仅处理指定场景 ID（用于 segment/audio/frames 子命令），例如 s01',
  })
  getScene(val: string): string {
    return val;
  }

  @Option({
    flags: '-f, --from <stage>',
    description:
      '全流程从指定阶段开始执行：dimensions/fetch/script/art/audio/frames/cover/compose/bilibili/bilibiliCover 或 1~10，默认从维度打分开始',
  })
  getFrom(val: string): string {
    return val;
  }

  private printRuntimeGuide() {
    console.log('VideoDailyCommand 运行说明:');
    console.log(
      'for linux   yarn cli video:daily -c <command> [--date <date>] [--scene <id>] [--from <stage>]',
    );
    console.log(
      'for windows npm run cli -- video:daily -c <command> [--date <date>] [--scene <id>] [--from <stage>]',
    );
    console.log('');
    console.log('可用子命令:');

    for (const item of this.getCommandDescriptions()) {
      console.log(`  ${item.name.padEnd(12, ' ')}${item.description}`);
    }

    console.log('');
    console.log('示例:');
    console.log(
      '  yarn cli video:daily -c dimensions --date 2026-12-27  # 补齐 2026-12-26 候选的 dimensions',
    );
    console.log('  yarn cli video:daily -c fetch --date 2026-12-01');
    console.log('  yarn cli video:daily -c script --date 2026-12-01');
    console.log(
      '  yarn cli video:daily -c segment --date 2026-12-01 --scene s01',
    );
    console.log('  yarn cli video:daily -c audio --date 2026-12-01');
    console.log(
      '  yarn cli video:daily -c audio --date 2026-12-01 --scene s01',
    );
    console.log('  yarn cli video:daily -c frames --date 2026-12-01');
    console.log(
      '  yarn cli video:daily -c frames --date 2026-12-01 --scene s01',
    );
    console.log('  yarn cli video:daily -c cover --date 2026-12-01');
    console.log('  yarn cli video:daily -c compose --date 2026-12-01');
    console.log(
      '  yarn cli video:daily -c bilibili --date 2026-12-01  # 生成 B站投稿简介 Markdown',
    );
    console.log(
      '  yarn cli video:daily -c bilibiliCover --date 2026-12-01  # 生成 B站投稿封面 PNG',
    );
    console.log(
      '  yarn cli video:daily --date 2026-12-01 --from audio  # 从配音阶段开始跑后续全流程',
    );
    console.log(
      '  yarn cli video:daily --date 2026-12-01 --from 5  # 同上，按阶段序号',
    );
    console.log(
      '  yarn cli video:daily --date 2026-12-01 --thinking  # 全流程 + thinking 模式',
    );
    console.log('  yarn cli video:daily -c all --date 2026-12-01');
  }

  private getCommandDescriptions() {
    return [
      {
        name: 'all',
        description:
          '执行全流程（默认行为，不传 -c 时等价），可通过 --date 指定日期',
      },
      {
        name: 'dimensions',
        description:
          'P0 维度打分：为指定视频日期对应候选（前一天）补齐缺失 dimensions，已有完整维度跳过不重复生成',
      },
      {
        name: 'fetchRaw',
        description: '调试：拉取昨日原始新闻行写入 output/video-news.json',
      },
      {
        name: 'fetch',
        description:
          'P1 取数：取昨日 AI 应用类有中文摘要的新闻，AI 筛选后写入 raw.json',
      },
      {
        name: 'script',
        description: 'P2 剧本改写：生成播讲稿与分镜并写入 script.json',
      },
      {
        name: 'segment',
        description:
          'P3 字幕切分调试：只调用 AI 切分并校验，打印每个场景的原因与最终切片，可通过 --scene 只看指定场景',
      },
      {
        name: 'audio',
        description:
          'P3 配音与字幕：生成 audio/*.mp3 与逐场景 audio/*.srt，可通过 --scene 只处理指定场景',
      },
      {
        name: 'art',
        description:
          'P4 页面画面：AI 依据每条新闻摘要生成各场景页面 HTML（frames 渲染时自动复用）',
      },
      {
        name: 'frames',
        description:
          'P4 画面截图：渲染 frames/*.png 场景画面，可通过 --scene 只处理指定场景',
      },
      {
        name: 'cover',
        description: 'P4 封面：渲染 cover.png',
      },
      {
        name: 'compose',
        description: 'P5/P6 合成质检：复用已有截图、配音、字幕合成成片并质检',
      },
      {
        name: 'bilibili',
        description:
          'P7 B站简介：依据剧本与新闻摘要生成 bilibili.md（标题、简介、分区、标签）',
      },
      {
        name: 'bilibiliCover',
        description:
          'P8 B站封面：AI 生成封面文案并渲染 bilibili-cover.png（1920×1080）',
      },
      {
        name: 'help',
        description: '打印本帮助信息',
      },
    ];
  }
}
