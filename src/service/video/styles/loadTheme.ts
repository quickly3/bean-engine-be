import { VideoTheme } from './theme.types';
import { HN_NEWSPRINT_THEME } from './themes/hn-newsprint';

/** 已注册的主题包：新增主题时在此登记即可 */
const THEMES: Record<string, VideoTheme> = {
  [HN_NEWSPRINT_THEME.name]: HN_NEWSPRINT_THEME,
};

const DEFAULT_THEME_NAME = HN_NEWSPRINT_THEME.name;

/**
 * 按主题名解析主题包；未配置或名字未知时回退默认主题。
 * 主题名来自配置 video.frameTheme（环境变量 VIDEO_FRAME_THEME）。
 */
export function resolveTheme(name?: string): VideoTheme {
  if (name && THEMES[name]) {
    return THEMES[name];
  }
  if (name && name !== DEFAULT_THEME_NAME) {
    // 未知主题名不打断流程，回退默认并保留告警线索
    console.warn(
      `未找到视频页面主题 ${name}，回退默认主题 ${DEFAULT_THEME_NAME}`,
    );
  }
  return HN_NEWSPRINT_THEME;
}
