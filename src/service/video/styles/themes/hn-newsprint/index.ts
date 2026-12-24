import { VideoTheme } from '../../theme.types';
import { THEME_CSS } from './theme';
import { THEME_ALLOWED_TAGS, THEME_CLASSES } from './manifest';

/** HackerNews 报纸印刷风主题（当前默认） */
export const HN_NEWSPRINT_THEME: VideoTheme = {
  name: 'hn-newsprint',
  css: THEME_CSS,
  classes: THEME_CLASSES,
  allowedTags: THEME_ALLOWED_TAGS,
};
