import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs';
import * as path from 'path';
import { chromium, Page } from 'playwright';
import { renderCoverHtml, renderSceneHtml } from './templates/scene.template';
import { resolveTheme } from './styles/loadTheme';
import { SceneFrame, VideoScene, VideoScript } from './video.types';

@Injectable()
export class VideoFrameService {
  private readonly logger = new Logger(VideoFrameService.name);

  constructor(private readonly configService: ConfigService) {}

  /**
   * P4：渲染 1920×1080 场景截图。
   * 并发数 > 1 时同一浏览器开多个 Page 同时渲染；并发数 = 1 时逐张渲染，
   * 并保留 sceneDelayMs 停顿便于观看。
   * 通过 VIDEO_HEADLESS 控制是否有头。
   */
  async renderScenes(
    script: VideoScript,
    workdir: string,
  ): Promise<SceneFrame[]> {
    const framesDir = path.join(workdir, 'frames');
    fs.mkdirSync(framesDir, { recursive: true });

    const frames: SceneFrame[] = [];
    const browser = await this.launchBrowser();
    const concurrency =
      this.configService.get<number>('video.concurrency') || 4;
    const total = script.scenes.length;
    const stageStart = Date.now();

    try {
      if (concurrency <= 1) {
        // 逐张渲染模式：保留停顿便于观看
        const page = await this.newPage(browser);
        const delayMs = this.sceneDelayMs();

        for (const [index, scene] of script.scenes.entries()) {
          await this.renderScenePage(
            page,
            scene,
            script.date,
            script.scenes,
            workdir,
            framesDir,
            frames,
            index + 1,
            total,
          );
          this.logProgress(
            `截图 ${index + 1}/${total}`,
            `${scene.id}（${scene.type}）`,
            stageStart,
          );
          if (delayMs > 0) {
            await this.sleep(delayMs);
          }
        }
        await page.close();
      } else {
        // 并发渲染模式：多个 Page 同时渲染不同场景
        this.logger.log(
          `开始截图：${total} 个场景，并发数 ${Math.min(concurrency, total)}`,
        );
        const pages = await Promise.all(
          Array.from({ length: Math.min(concurrency, total) }, () =>
            this.newPage(browser),
          ),
        );

        let cursor = 0;
        let done = 0;
        await Promise.all(
          pages.map(async (page) => {
            while (cursor < total) {
              const index = cursor++;
              const scene = script.scenes[index];
              await this.renderScenePage(
                page,
                scene,
                script.date,
                script.scenes,
                workdir,
                framesDir,
                frames,
                index + 1,
                total,
              );
              done++;
              this.logProgress(
                `截图 ${done}/${total}`,
                `${scene.id}（${scene.type}）`,
                stageStart,
              );
            }
          }),
        );

        await Promise.all(pages.map((page) => page.close()));
      }
    } finally {
      await browser.close();
    }

    this.logger.log(`画面渲染完成：${frames.length} 张场景截图`);
    return frames;
  }

  private newPage(browser: Awaited<ReturnType<typeof chromium.launch>>) {
    return browser.newPage({
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 1,
    });
  }

  private async renderScenePage(
    page: Page,
    scene: VideoScene,
    date: string,
    scenes: VideoScene[],
    workdir: string,
    framesDir: string,
    frames: SceneFrame[],
    sceneIndex?: number,
    sceneTotal?: number,
  ): Promise<void> {
    const customBody = this.loadCustomBody(workdir, scene);
    const html = renderSceneHtml(scene, date, {
      sceneIndex,
      sceneTotal,
      scenes,
      customBody,
      themeCss: this.theme().css,
    });
    await page.setContent(html, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() =>
      (window as unknown as { __fitStage?: () => void }).__fitStage?.(),
    );

    const framePath = path.join(framesDir, `${scene.id}.png`);
    await page.screenshot({ path: framePath });
    frames.push({ sceneId: scene.id, framePath });
  }

  /**
   * 读取 AI 生成的场景页面 HTML（scene-html/{id}-{hash}.html）。
   * 缺失或读取失败时返回 undefined，回退 scene.template 固定模板。
   */
  private loadCustomBody(
    workdir: string,
    scene: VideoScene,
  ): string | undefined {
    const bodyPath = path.join(
      workdir,
      'scene-html',
      `${scene.id}-${scene.sourceHash}.html`,
    );
    try {
      const body = fs.readFileSync(bodyPath, 'utf-8');
      return body.trim() || undefined;
    } catch {
      return undefined;
    }
  }

  /** 打印形如 [截图 4/12] s04（已耗时 32s） 的进度日志 */
  private logProgress(label: string, detail: string, stageStart: number) {
    const seconds = Math.floor((Date.now() - stageStart) / 1000);
    this.logger.log(`[${label}] ${detail}（已耗时 ${seconds}s）`);
  }

  /**
   * P4：渲染封面
   */
  async renderCover(script: VideoScript, workdir: string): Promise<string> {
    const coverPath = path.join(workdir, 'cover.png');
    const browser = await this.launchBrowser();

    try {
      const page = await browser.newPage({
        viewport: { width: 1920, height: 1080 },
        deviceScaleFactor: 1,
      });
      const html = renderCoverHtml(
        script.title,
        script.date,
        script.scenes.length,
        this.theme().css,
      );
      await page.setContent(html, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
      await page.evaluate(() =>
        (window as unknown as { __fitStage?: () => void }).__fitStage?.(),
      );
      await page.screenshot({ path: coverPath });
    } finally {
      await browser.close();
    }

    return coverPath;
  }

  /**
   * 将完整 HTML 渲染为 PNG 截图（供封面类模板复用浏览器与字体加载逻辑）。
   * 模板可自带 window.__fitStage 自适应脚本，存在时在截图前执行。
   */
  async renderHtmlToPng(html: string, outPath: string): Promise<string> {
    const browser = await this.launchBrowser();
    try {
      const page = await browser.newPage({
        viewport: { width: 1920, height: 1080 },
        deviceScaleFactor: 1,
      });
      await page.setContent(html, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
      await page.evaluate(() =>
        (window as unknown as { __fitStage?: () => void }).__fitStage?.(),
      );
      await page.screenshot({ path: outPath });
      await page.close();
    } finally {
      await browser.close();
    }
    return outPath;
  }

  /** 当前配置的视频页面主题包（video.frameTheme，默认 hn-newsprint） */
  private theme() {
    return resolveTheme(this.configService.get<string>('video.frameTheme'));
  }

  private async launchBrowser() {
    const headless = this.configService.get<boolean>('video.headless');
    return chromium.launch({
      headless,
      executablePath: this.resolveExecutablePath(),
    });
  }

  private sceneDelayMs(): number {
    return this.configService.get<number>('video.sceneDelayMs') ?? 800;
  }

  /**
   * 浏览器可执行文件选择顺序：
   * 1. VIDEO_CHROMIUM_EXECUTABLE 显式配置
   * 2. 有头模式：本机 ms-playwright 里的完整版 Chromium（headless shell 不支持有头）
   * 3. 无头模式：.browsers 下手动安装的 headless shell
   */
  private resolveExecutablePath(): string | undefined {
    const configured = this.configService.get<string>(
      'video.chromiumExecutable',
    );
    if (configured) {
      return configured;
    }

    const headless = this.configService.get<boolean>('video.headless');

    if (!headless) {
      const headed = path.join(
        this.msPlaywrightDir(),
        'chromium-1161',
        'chrome-win',
        'chrome.exe',
      );
      if (fs.existsSync(headed)) {
        return headed;
      }
    }

    const local = path.join(
      process.cwd(),
      '.browsers',
      'chromium_headless_shell-1208',
      'chrome-headless-shell-win64',
      'chrome-headless-shell.exe',
    );
    return fs.existsSync(local) ? local : undefined;
  }

  private msPlaywrightDir(): string {
    return (
      process.env.PLAYWRIGHT_BROWSERS_PATH ||
      path.join(process.env.LOCALAPPDATA || process.cwd(), 'ms-playwright')
    );
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
