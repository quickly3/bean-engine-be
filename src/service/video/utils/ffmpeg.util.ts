import { execFile } from 'child_process';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

const MAX_BUFFER = 20 * 1024 * 1024;

export interface RunFfmpegOptions {
  cwd?: string;
  timeout?: number;
}

/**
 * 执行 ffmpeg 命令，失败时抛出带 stderr 摘要的错误
 */
export async function runFfmpeg(
  args: string[],
  options: RunFfmpegOptions = {},
): Promise<void> {
  const { cwd, timeout = 10 * 60_000 } = options;
  try {
    await execFileAsync(
      'ffmpeg',
      ['-hide_banner', '-loglevel', 'error', '-y', ...args],
      { cwd, timeout, maxBuffer: MAX_BUFFER },
    );
  } catch (error) {
    throw new Error(`ffmpeg 执行失败: ${getErrorOutput(error)}`);
  }
}

/**
 * 读取媒体文件时长（秒）
 */
export async function probeDuration(filePath: string): Promise<number> {
  const { stdout } = await execFileAsync('ffprobe', [
    '-v',
    'error',
    '-show_entries',
    'format=duration',
    '-of',
    'default=noprint_wrappers=1:nokey=1',
    filePath,
  ]);
  const duration = Number.parseFloat(stdout.trim());
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error(`无法读取媒体时长: ${filePath}`);
  }
  return duration;
}

/**
 * 校验媒体文件是否包含音频流
 */
export async function hasAudioStream(filePath: string): Promise<boolean> {
  const { stdout } = await execFileAsync('ffprobe', [
    '-v',
    'error',
    '-select_streams',
    'a',
    '-show_entries',
    'stream=codec_name',
    '-of',
    'csv=p=0',
    filePath,
  ]);
  return stdout.trim().length > 0;
}

function getErrorOutput(error: unknown): string {
  const err = error as { stderr?: string; message?: string };
  const stderr = (err?.stderr || '').trim();
  if (stderr) {
    return stderr.split('\n').slice(-5).join(' | ');
  }
  return err?.message || 'unknown error';
}
