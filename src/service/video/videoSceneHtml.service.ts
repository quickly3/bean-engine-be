import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs';
import * as path from 'path';
import { DeepSeekService } from 'src/service/ai/deepseek.service';
import { VIDEO_SCENE_HTML_PROMPT } from 'src/prompts/video-scene-html.prompt';
import { resolveTheme } from './styles/loadTheme';
import { VideoTheme } from './styles/theme.types';
import {
  VideoScene,
  VideoScript,
  VideoSource,
  VideoSourceItem,
} from './video.types';

/** 单页可见文字下限：低于此值视为空页面，回退模板 */
const MIN_VISIBLE_TEXT = 8;
/** 生成重试次数：首次 + 反馈重试 */
const MAX_ARTICLE_ATTEMPTS = 2;
/** 并发生成页数 */
const GENERATE_CONCURRENCY = 3;

/** 禁止出现的模式：外链资源、脚本、绝对定位、事件属性 */
const FORBIDDEN_PATTERN =
  /<\s*\/?\s*(script|style|link|iframe|img|svg|video|audio|meta)\b|url\s*\(|@import|javascript:|position\s*:\s*(fixed|absolute)|\bon[a-z]+\s*=/i;

export interface SceneHtmlResult {
  generated: string[];
  reused: string[];
  fallback: string[];
}

/**
 * P4 页面画面：为每个场景调用 LLM 生成内容区 HTML 片段。
 * 产物落盘 scene-html/{sceneId}-{sourceHash}.html，
 * 帧渲染时自动复用；生成失败的场景回退 scene.template 模板。
 */
@Injectable()
export class VideoSceneHtmlService {
  private readonly logger = new Logger(VideoSceneHtmlService.name);

  /** 本服务所有 LLM 调用使用的模型，由 pipeline 在流程开始时设置 */
  modelType: 'flash' | 'pro' = 'flash';

  /** 是否开启 LLM thinking 模式，由 pipeline 在流程开始时设置，默认开启 */
  thinking = true;

  constructor(
    private readonly deepSeekService: DeepSeekService,
    private readonly configService: ConfigService,
  ) {}

  /** 当前配置的视频页面主题包（video.frameTheme，默认 hn-newsprint） */
  private theme(): VideoTheme {
    return resolveTheme(this.configService.get<string>('video.frameTheme'));
  }

  /** 从主题包 manifest 生成提示词的"可用 class"清单 */
  private buildClassList(theme: VideoTheme): string {
    return theme.classes
      .map((entry) => {
        const display = entry.name
          .split(' ')
          .map((part) => (theme.allowedTags.includes(part) ? part : `.${part}`))
          .join(' ');
        return `- ${display}：${entry.desc}`;
      })
      .join('\n');
  }

  async generateSceneBodies(
    script: VideoScript,
    source: VideoSource,
    workdir: string,
  ): Promise<SceneHtmlResult> {
    const outDir = path.join(workdir, 'scene-html');
    fs.mkdirSync(outDir, { recursive: true });

    const result: SceneHtmlResult = { generated: [], reused: [], fallback: [] };
    const pending: { scene: VideoScene; item?: VideoSourceItem }[] = [];

    for (const scene of script.scenes) {
      const file = this.bodyPath(outDir, scene);
      if (fs.existsSync(file)) {
        result.reused.push(scene.id);
        continue;
      }
      pending.push({ scene, item: this.matchSource(scene, source) });
    }

    if (pending.length) {
      this.logger.log(
        `开始生成场景页面：${pending.length} 个（复用 ${result.reused.length} 个缓存）...`,
      );
    }

    let cursor = 0;
    const workers = Array.from(
      { length: Math.min(GENERATE_CONCURRENCY, pending.length) },
      async () => {
        while (cursor < pending.length) {
          const { scene, item } = pending[cursor++];
          const body = await this.generateOne(scene, item, script.date);
          if (body) {
            fs.writeFileSync(this.bodyPath(outDir, scene), body, 'utf-8');
            result.generated.push(scene.id);
          } else {
            result.fallback.push(scene.id);
          }
        }
      },
    );
    await Promise.all(workers);

    if (result.fallback.length) {
      this.logger.warn(
        `以下场景生成失败，回退模板渲染：${result.fallback.join('、')}`,
      );
    }
    this.logger.log(
      `场景页面完成：新生成 ${result.generated.length}，缓存复用 ${result.reused.length}，回退模板 ${result.fallback.length}`,
    );
    return result;
  }

  /** 单页生成：校验失败带反馈重试一次，仍失败返回 undefined（回退模板）。
   *  公开给单条新闻场景页接口（HackNewsScenePageService）复用校验与重试逻辑 */
  async generateOne(
    scene: VideoScene,
    item: VideoSourceItem | undefined,
    date: string,
  ): Promise<string | undefined> {
    const payload = {
      date,
      scene: {
        id: scene.id,
        type: scene.type,
        heading: scene.heading,
        subheading: scene.subheading,
        narration: scene.narration,
        bullets: scene.bullets,
      },
      summary: item?.summaryCn ?? '（本场景不对应单条新闻，依据分镜文案设计）',
    };

    let violations: string[] = [];
    for (let attempt = 1; attempt <= MAX_ARTICLE_ATTEMPTS; attempt++) {
      const feedback = violations.length
        ? `\n\n上一次输出存在以下问题，必须全部修复后重新输出完整 HTML 片段：\n${violations.join('\n')}`
        : '';

      try {
        const resp = await this.deepSeekService.chatWithSystem({
          system: '你是严谨的报纸版面设计师，只输出 HTML 片段本身。',
          message: `${this.buildPrompt()}${JSON.stringify(payload)}${feedback}`,
          type: this.modelType,
          thinking: this.thinking ? { type: 'enabled' } : undefined,
          label: `场景页面 ${scene.id}（第 ${attempt} 次）`,
        });
        const body = this.validate(resp);
        if (typeof body === 'string') {
          return body;
        }
        violations = body;
      } catch (error) {
        violations = [
          `输出无法解析：${error instanceof Error ? error.message : 'unknown error'}`,
        ];
      }
    }
    return undefined;
  }

  /** 组装提示词：主题包的 class 清单与标签白名单动态填充 */
  private buildPrompt(): string {
    const theme = this.theme();
    return VIDEO_SCENE_HTML_PROMPT.replace(
      '{{CLASS_LIST}}',
      this.buildClassList(theme),
    ).replace('{{TAG_LIST}}', theme.allowedTags.join('/'));
  }

  /**
   * 校验模型输出的 HTML 片段：剥掉 markdown 围栏，检查禁止模式与主题包标签白名单。
   * 合法返回 HTML 文本；不合法返回违规描述数组（用于反馈重试）。
   */
  private validate(content: string): string | string[] {
    const body = content
      .replace(/^\s*```(?:html)?\s*/i, '')
      .replace(/\s*```\s*$/i, '')
      .trim();

    if (!body) {
      return ['输出为空'];
    }

    const forbidden = body.match(new RegExp(FORBIDDEN_PATTERN.source, 'gi'));
    if (forbidden) {
      return [
        `出现了被禁止的内容：${[...new Set(forbidden)].join('、')}。只能输出纯排版 HTML，禁止脚本/样式标签/外链资源/绝对定位。`,
      ];
    }

    // 字号可读性兜底：禁止通过内联小字号把过多内容硬塞进一页
    const inlineFontSizes = [
      ...body.matchAll(/font-size\s*:\s*(\d+(?:\.\d+)?)px/gi),
    ].map((match) => Number(match[1]));
    const tooSmall = inlineFontSizes.filter((size) => size < 26);
    if (tooSmall.length) {
      return [
        `出现了过小的内联字号：${[...new Set(tooSmall)].join('、')}px。正文不得小于 26px，请删掉内联 font-size 改用主题默认字号，或精简内容、改用 .two-col / .briefgrid 等双栏版式。`,
      ];
    }

    const allowedTags = new Set(this.theme().allowedTags);
    const tags = [...body.matchAll(/<\/?\s*([a-zA-Z][a-zA-Z0-9-]*)/g)].map(
      (match) => match[1].toLowerCase(),
    );
    const invalidTags = [
      ...new Set(tags.filter((tag) => !allowedTags.has(tag))),
    ];
    if (invalidTags.length) {
      return [
        `使用了白名单之外的标签：${invalidTags.join('、')}。只能使用提示词中列出的标签与 class。`,
      ];
    }

    const visible = body.replace(/<[^>]+>/g, '').replace(/\s+/g, '');
    if ([...visible].length < MIN_VISIBLE_TEXT) {
      return ['可见文字过少，页面必须呈现这条新闻的具体内容'];
    }
    return body;
  }

  /** 剧本场景 → 对应新闻：优先 sourceId，否则按标题双向包含匹配 */
  private matchSource(
    scene: VideoScene,
    source: VideoSource,
  ): VideoSourceItem | undefined {
    if (scene.sourceId) {
      const byId = source.items.find((item) => item.id === scene.sourceId);
      if (byId) {
        return byId;
      }
    }
    const key = scene.heading.replace(/\s+/g, '').toLowerCase();
    if (!key) {
      return undefined;
    }
    return source.items.find((item) =>
      [item.titleCn, item.title].some((title) => {
        const normalized = (title || '').replace(/\s+/g, '').toLowerCase();
        return normalized.includes(key) || key.includes(normalized);
      }),
    );
  }

  /** 页面 HTML 缓存文件：文件名带 narration hash，剧本变化后自动失效 */
  private bodyPath(outDir: string, scene: VideoScene): string {
    return path.join(outDir, `${scene.id}-${scene.sourceHash}.html`);
  }
}
