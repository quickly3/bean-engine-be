import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs';
import * as path from 'path';
import { chromium } from 'playwright';
import { renderCoverHtml, renderSceneHtml } from './templates/scene.template';
import { SceneFrame, VideoScript } from './video.types';

@Injectable()
export class VideoFrameService {
  private readonly logger = new Logger(VideoFrameService.name);

  constructor(private readonly configService: ConfigService) {}

  /**
   * P4：逐场景渲染 1920×1080 截图。
   * 默认有头模式（弹出浏览器窗口，逐场景可见，每张之间停顿便于观看）；
   * 设置 VIDEO_HEADLESS=true 切回无头。
   */
  async renderScenes(
    script: VideoScript,
    workdir: string,
  ): Promise<SceneFrame[]> {
    const framesDir = path.join(workdir, 'frames');
    fs.mkdirSync(framesDir, { recursive: true });

    const frames: SceneFrame[] = [];
    const browser = await this.launchBrowser();

    try {
      const page = await browser.newPage({
        viewport: { width: 1920, height: 1080 },
        deviceScaleFactor: 1,
      });

      const delayMs = this.sceneDelayMs();
      const total = script.scenes.length;
      const stageStart = Date.now();

      for (const [index, scene] of script.scenes.entries()) {
        const html = renderSceneHtml(scene, script.date);
        await page.setContent(html, { waitUntil: 'load' });
        await page.evaluate(() => document.fonts.ready);

        const framePath = path.join(framesDir, `${scene.id}.png`);
        await page.screenshot({ path: framePath });
        frames.push({ sceneId: scene.id, framePath });
        this.logProgress(
          `截图 ${index + 1}/${total}`,
          `${scene.id}（${scene.type}）`,
          stageStart,
        );

        if (delayMs > 0) {
          await this.sleep(delayMs);
        }
      }
    } finally {
      await browser.close();
    }

    this.logger.log(`画面渲染完成：${frames.length} 张场景截图`);
    return frames;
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
      );
      await page.setContent(html, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: coverPath });
    } finally {
      await browser.close();
    }

    return coverPath;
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
