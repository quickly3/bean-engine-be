import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { JwtAuthGuard } from 'src/service/auth/jwt-auth.guard';
import { HackNewsScenePageService } from 'src/service/hacknews/hackNewsScenePage.service';

@ApiTags('hacknews')
@ApiBearerAuth()
@Controller('hacknews')
export class HackNewsScenePageController {
  constructor(
    private readonly scenePageService: HackNewsScenePageService,
  ) {}

  @Post('scene-page')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary: '根据单条新闻的中文摘要生成 AI 日报场景页（需登录）',
    description:
      '复用视频日报 P4 页面画面流程：LLM 按主题包设计系统生成页面主体，套上完整报纸版式外壳后存入 HackNewsScenePage 表；同一摘要内容命中缓存直接复用，并在 HackNews 主表标记 scenePageGenerated。',
  })
  @ApiBody({
    description: '场景页参数',
    schema: {
      type: 'object',
      properties: {
        id: {
          type: 'number',
          description: 'HackerNews 记录 ID',
          example: 12345678,
        },
      },
      required: ['id'],
    },
  })
  @ApiUnauthorizedResponse({ description: 'Token 缺失、无效或已过期' })
  async generateScenePage(@Body() payload: { id?: number }) {
    const hackNewsId = Number(payload?.id);
    if (!hackNewsId || Number.isNaN(hackNewsId)) {
      throw new BadRequestException('id 不能为空且必须是数字');
    }
    return this.scenePageService.generateScenePage(hackNewsId);
  }

  @Get('scene-page/:id')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({
    summary: '获取已生成的单条新闻 AI 日报场景页 HTML（需登录）',
    description: '从 HackNewsScenePage 表读取完整页面 HTML，以 text/html 返回',
  })
  @ApiParam({
    name: 'id',
    description: 'HackerNews 记录 ID',
    example: 12345678,
  })
  @ApiUnauthorizedResponse({ description: 'Token 缺失、无效或已过期' })
  async getScenePage(@Param('id') id: string, @Res() res: Response) {
    const hackNewsId = Number(id);
    if (!hackNewsId || Number.isNaN(hackNewsId)) {
      throw new BadRequestException('id 必须是数字');
    }
    const html = await this.scenePageService.getScenePageHtml(hackNewsId);
    res.type('html').send(html);
  }
}
