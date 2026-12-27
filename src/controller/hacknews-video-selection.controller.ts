import {
  Body,
  Controller,
  Get,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { JwtAuthGuard } from 'src/service/auth/jwt-auth.guard';
import { HackNewsVideoSelectionService } from 'src/service/hacknews/hackNewsVideoSelection.service';

@ApiTags('hacknews')
@ApiBearerAuth()
@Controller('hacknews')
export class HackNewsVideoSelectionController {
  constructor(
    private readonly videoSelectionService: HackNewsVideoSelectionService,
  ) {}

  @Get('video-selection')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary: '查询视频日报选题候选列表（含 AI 吸引力打分，需登录）',
  })
  @ApiQuery({
    name: 'date',
    required: false,
    description: '日期，格式 YYYY-MM-DD，缺省为昨天；未分析的条目会后台自动打分',
  })
  @ApiUnauthorizedResponse({ description: 'Token 缺失、无效或已过期' })
  async getVideoSelection(@Query('date') date?: string) {
    return this.videoSelectionService.listCandidates(date);
  }

  @Post('video-selection')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: '保存视频日报人工终选名单（需登录，最多 15 条）' })
  @ApiBody({
    description: '终选参数',
    schema: {
      type: 'object',
      properties: {
        date: {
          type: 'string',
          description: '日期，格式 YYYY-MM-DD，缺省为昨天',
          example: '2026-12-26',
        },
        ids: {
          type: 'array',
          items: { type: 'number' },
          description: '终选的 HackerNews 记录 ID 列表',
        },
      },
      required: ['ids'],
    },
  })
  @ApiUnauthorizedResponse({ description: 'Token 缺失、无效或已过期' })
  async saveVideoSelection(@Body() payload: { date?: string; ids?: number[] }) {
    return this.videoSelectionService.saveSelection(
      payload?.date,
      Array.isArray(payload?.ids) ? payload.ids : [],
    );
  }
}
