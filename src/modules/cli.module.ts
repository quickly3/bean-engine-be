import { Module } from '@nestjs/common';
import { AppService } from '../service/app.service';
import { ElasticsearchModule } from '@nestjs/elasticsearch';
import { ConfigModule, ConfigService } from '@nestjs/config';
import configuration from 'src/config';
import { SearchService } from 'src/service/search.service';
import { AuthorService } from 'src/service/author.service';
import { ArticleService } from 'src/service/article.service';
import { GraphService } from 'src/service/graph.service';
import { CommandModule } from 'nestjs-command';
import { SyncService } from 'src/service/sync.sevice';
import { PromptsService } from 'src/service/ai/prompts.service';
import { AiCommand } from 'src/commands/ai.command';
import { ScheduleModule } from '@nestjs/schedule';
import { DailyReportService } from 'src/service/dailyReport.service';
import { HackerNewsService } from 'src/service/hackerNews.service';
import { SpiderService } from 'src/service/spider/spider.service';
import { SpiderCommand } from 'src/commands/spider.command';
import { GitCommand } from 'src/commands/git.command';
import { GitService } from 'src/service/git.service';
import { RssService } from 'src/service/rss/rss.service';
import { AiToolService } from 'src/service/ai/aiTool.service';
import { BiliService } from 'src/service/bili/bili.service';
import { PrismaModule } from 'src/prisma/prisma.module';
import { PrismaService } from 'src/prisma/prisma.service';
import { WbgCommand } from 'src/commands/wbg.command';
import { WbgService } from 'src/service/wbg.service';
import { WbgApiService } from 'src/service/wbg-api.service';
import { DeepSeekService } from 'src/service/ai/deepseek.service';
import { GuanCommand } from 'src/commands/guan.command';
import { GuanService } from 'src/service/guan/guan.service';
import { LlmBaseService } from 'src/service/ai/llm-base.service';
import { HacknewsCommand } from 'src/commands/hacknews.command';
import { ArkAiService } from 'src/service/ai/arkAi.service';
import { FeishuCommand } from 'src/commands/feishu.command';
import { HacknewsAgentService } from 'src/service/agent/hacknewsAgent.service';
import { HackNewsSummaryQueueService } from 'src/service/hacknewsSummaryQueue.service';
import { HackNewsSummaryBatchService } from 'src/service/hacknews/hackNewsSummaryBatch.service';
import { VideoDailyCommand } from 'src/commands/video.command';
import { VideoPipelineService } from 'src/service/video/videoPipeline.service';
import { VideoStageService } from 'src/service/video/videoStage.service';
import { VideoScriptService } from 'src/service/video/videoScript.service';
import { VideoAudioService } from 'src/service/video/videoAudio.service';
import { VideoFrameService } from 'src/service/video/videoFrame.service';
import { VideoSceneHtmlService } from 'src/service/video/videoSceneHtml.service';
import { VideoComposeService } from 'src/service/video/videoCompose.service';
import { VideoBilibiliService } from 'src/service/video/videoBilibili.service';
import { HackNewsVideoSelectionService } from 'src/service/hacknews/hackNewsVideoSelection.service';
import { AuthModule } from './auth.module';
import { UserCommand } from 'src/commands/user.command';

@Module({
  imports: [
    CommandModule,
    PrismaModule,
    AuthModule,
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
    }),
    ElasticsearchModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        // eslint-disable-next-line @typescript-eslint/no-misused-promises
        ...configService.get('es'),
      }),
    }),
    ScheduleModule.forRoot(),
  ],
  controllers: [],
  providers: [
    AppService,
    SearchService,
    AuthorService,
    ArticleService,
    GraphService,
    AiCommand,
    SpiderCommand,
    GitCommand,
    SyncService,
    PromptsService,
    DailyReportService,
    HackerNewsService,
    SpiderService,
    RssService,
    GitService,
    AiToolService,
    BiliService,
    PrismaService,
    WbgApiService,
    WbgService,
    WbgCommand,
    DeepSeekService,
    GuanCommand,
    GuanService,
    LlmBaseService,
    HacknewsCommand,
    ArkAiService,
    FeishuCommand,
    HacknewsAgentService,
    HackNewsSummaryQueueService,
    HackNewsSummaryBatchService,
    VideoDailyCommand,
    VideoPipelineService,
    VideoStageService,
    VideoScriptService,
    VideoAudioService,
    VideoFrameService,
    VideoSceneHtmlService,
    VideoComposeService,
    VideoBilibiliService,
    HackNewsVideoSelectionService,
    UserCommand,
  ],
})
export class CliModule {}
