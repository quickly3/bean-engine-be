import {
  Injectable,
  Logger,
  OnModuleInit,
  OnModuleDestroy,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PrismaService.name);

  async onModuleInit() {
    // 连接失败不阻塞启动：配音、合成等 CLI 阶段不依赖数据库，
    // 真正执行数据库查询时 Prisma 会再抛出具体错误
    try {
      await this.$connect();
    } catch (error) {
      this.logger.warn(
        `数据库连接失败（不影响不依赖数据库的 CLI 阶段）: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
    }
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
