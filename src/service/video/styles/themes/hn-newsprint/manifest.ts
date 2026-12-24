import { ThemeClassEntry } from '../../theme.types';

/**
 * hn-newsprint 主题的 AI 页面生成白名单：
 * 同时驱动提示词的"可用 class"段落与输出校验，主题更换后提示词自动同步。
 */
export const THEME_CLASSES: ThemeClassEntry[] = [
  { name: 'kicker', desc: '橙色栏目小标签（如"深讲""快讯""趋势总结"）' },
  { name: 'h1', desc: '特大标题（150px，仅片头片尾用）' },
  { name: 'h2', desc: '大标题（88px）' },
  { name: 'rule', desc: '橙色短横线分隔' },
  { name: 'hairline', desc: '细分隔线' },
  { name: 'sub', desc: '副标题' },
  { name: 'narration', desc: '正文段落' },
  { name: 'narration small', desc: '弱化正文（更小更灰）' },
  { name: 'clamp', desc: '配合文本类 class 使用，最多显示 5 行' },
  { name: 'pull', desc: '橙色左竖线拉引（结论/金句）' },
  { name: 'rows', desc: '编号要点列表容器（配合 .row，超过 6 条加 .compact）' },
  { name: 'row', desc: '编号要点列表行' },
  { name: 'rownum', desc: '列表行左侧衬线大序号' },
  { name: 'rowtext', desc: '列表行正文' },
  { name: 'statnum', desc: '巨大衬线数字（整页核心数字时用）' },
  { name: 'statlabel', desc: '巨大数字下方的含义说明' },
  { name: 'huge', desc: '行内特大衬线数字（数字出现在句中时用）' },
  { name: 'tag', desc: '橙色描边小徽章（短标签）' },
  { name: 'quotetext', desc: '引言原句（斜体衬线 + 橙色竖线）' },
  { name: 'quoteattr', desc: '引言的说话人署名' },
  { name: 'compare', desc: '左右两栏对比容器（配合 .col 与 .vs）' },
  { name: 'col', desc: '对比栏' },
  { name: 'coltitle', desc: '对比栏标题' },
  { name: 'coltext', desc: '对比栏说明' },
  { name: 'vs', desc: '对比栏中央的 VS 字样' },
  { name: 'tlrow', desc: '时间线行' },
  { name: 'tltime', desc: '时间线行的时间' },
  { name: 'tltext', desc: '时间线行的事件' },
  { name: 'center', desc: '整体居中版式（片头片尾用）' },
  { name: 'accent', desc: '行内橙色强调词' },
  { name: 'dim', desc: '行内弱化灰' },
  { name: 'serif', desc: '衬线字体修饰' },
];

/** AI 页面生成允许使用的 HTML 标签白名单 */
export const THEME_ALLOWED_TAGS = [
  'div',
  'span',
  'p',
  'h1',
  'h2',
  'h3',
  'h4',
  'ul',
  'ol',
  'li',
  'em',
  'strong',
  'b',
  'i',
  'br',
  'hr',
  'blockquote',
  'small',
];
