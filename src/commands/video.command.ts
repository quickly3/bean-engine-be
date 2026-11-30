import { Command, CommandRunner, Option } from 'nest-commander';
import { exit } from 'process';
import { VideoPipelineService } from 'src/service/video/videoPipeline.service';

@Command({
  name: 'video:daily',
  description:
    '取最近 20 条有中文摘要的 HackNews，生成 AI 日报讲解视频。用法: yarn cli video:daily [--date YYYY-MM-DD]',
})
export class VideoDailyCommand extends CommandRunner {
  constructor(private readonly videoPipelineService: VideoPipelineService) {
    super();
  }

  async run(_passedParam: string[], options?: any): Promise<void> {
    void _passedParam;

    try {
      const meta = await this.videoPipelineService.run({
        date: options?.date,
      });

      console.log(`\n视频日期: ${meta.date}`);
      console.log(`新闻数量: ${meta.sourceCount}`);
      console.log(`场景数量: ${meta.sceneCount}`);
      console.log(`视频时长: ${meta.duration.toFixed(1)}s`);
      console.log(`视频文件: ${meta.videoPath}`);
      console.log(`生成耗时: ${(meta.elapsedMs / 1000).toFixed(1)}s`);
    } catch (error) {
      console.error('生成视频失败:', error);
      exit(1);
    }
  }

  @Option({
    flags: '--date [date]',
    description: '视频日期，格式 YYYY-MM-DD，不传则使用当天日期',
  })
  getDate(val: string): string {
    return val;
  }
}
