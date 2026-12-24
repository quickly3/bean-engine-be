import { VideoScene, VideoSceneType } from '../video.types';
import { SceneRenderOptions } from '../styles/theme.types';

export function renderSceneHtml(
  scene: VideoScene,
  date: string,
  options: SceneRenderOptions = {},
): string {
  const { sceneIndex, sceneTotal, scenes, customBody, themeCss } = options;
  const pageNum =
    sceneIndex && sceneTotal
      ? `<span class="page">${String(sceneIndex).padStart(2, '0')}/${String(sceneTotal).padStart(2, '0')}</span>`
      : '';
  const ghostNum =
    sceneIndex && scene.type !== 'title' && scene.type !== 'outro'
      ? `<div class="ghost">${String(sceneIndex).padStart(2, '0')}</div>`
      : '';
  const chaptersHtml = scenes?.length
    ? renderChaptersBar(scenes, (sceneIndex || 1) - 1)
    : '';
  // AI 生成的页面主体优先；未提供或为空时回退到按 type 的固定模板
  const body =
    customBody && customBody.trim() ? customBody : renderBody(scene, date);

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<style>${themeCss || ''}</style>
</head>
<body>
<div class="stage">
  ${ghostNum}
  <div class="masthead">
    <div class="brand">Hacknews AI日报</div>
    <div class="mastmeta">${escapeHtml(date)}${pageNum ? `&nbsp;&nbsp;·&nbsp;&nbsp;${pageNum}` : ''}</div>
  </div>
  <div class="content"><div class="fit">${body}</div></div>
  ${chaptersHtml}
</div>
<script>
/* 内容超出可用高度时整体等比缩小（如多行 bullets），保证不裁切 */
window.__fitStage = function () {
  var content = document.querySelector('.content');
  var fit = document.querySelector('.fit');
  if (!content || !fit) return;
  fit.style.transform = 'none';
  var need = fit.offsetHeight;
  var avail = content.clientHeight;
  if (need > avail && need > 0) {
    var scale = avail / need;
    fit.style.transformOrigin = 'center center';
    fit.style.transform = 'scale(' + scale.toFixed(4) + ')';
  }
};
</script>
</body>
</html>`;
}

export function renderCoverHtml(
  title: string,
  date: string,
  total: number,
  themeCss?: string,
): string {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<style>${themeCss || ''}</style>
</head>
<body>
<div class="stage">
  <div class="masthead">
    <div class="brand">Hacknews AI日报</div>
    <div class="mastmeta">${escapeHtml(date)}</div>
  </div>
  <div class="ghost serif">AI</div>
  <div class="content center"><div class="fit">
    <div class="kicker">HACKNEWS AI DAILY</div>
    <h1>${escapeHtml(title || 'Hacknews AI日报')}</h1>
    <div class="rule"></div>
    <div class="sub">${escapeHtml(date)} · 今日 ${total} 条精选</div>
  </div></div>
</div>
<script>window.__fitStage = function () {
  var content = document.querySelector('.content');
  var fit = document.querySelector('.fit');
  if (!content || !fit) return;
  fit.style.transform = 'none';
  var need = fit.offsetHeight;
  var avail = content.clientHeight;
  if (need > avail && need > 0) {
    var scale = avail / need;
    fit.style.transformOrigin = 'center center';
    fit.style.transform = 'scale(' + scale.toFixed(4) + ')';
  }
};</script>
</body>
</html>`;
}

function renderBody(scene: VideoScene, date: string): string {
  const heading = escapeHtml(scene.heading);
  const narration = escapeHtml(scene.narration);
  const bullets = scene.bullets || [];

  switch (scene.type) {
    case 'title':
      return `
    <div class="kicker">HACKNEWS AI DAILY</div>
    <h1>${heading}</h1>
    <div class="rule"></div>
    <div class="sub">${escapeHtml(scene.subheading || date)}</div>
    <div class="narration small clamp" style="margin-top:30px">${narration}</div>`;

    case 'bullets': {
      const compact = bullets.length > 6 ? ' compact' : '';
      return `
    <h2>${heading}</h2>
    <div class="hairline"></div>
    <ul class="rows${compact}" style="list-style:none">
      ${bullets
        .map(
          (bullet, index) =>
            `<li class="row"><span class="rownum">${String(index + 1).padStart(2, '0')}</span><span class="rowtext">${escapeHtml(bullet)}</span></li>`,
        )
        .join('')}
    </ul>`;
    }

    case 'list':
      return `
    <h2>${heading}</h2>
    <div class="hairline"></div>
    ${
      bullets.length
        ? `<ul class="rows" style="list-style:none">${bullets
            .map(
              (bullet, index) =>
                `<li class="row"><span class="rownum">${String(index + 1).padStart(2, '0')}</span><span class="rowtext">${escapeHtml(bullet)}</span></li>`,
            )
            .join('')}</ul>`
        : `<p class="narration clamp">${narration}</p>`
    }`;

    case 'article':
    case 'flash': {
      // 边听边读：深讲场景主内容在 bullets（画面要点），narration 只是大意；
      // 要点超过 5 条时用 compact 排版，配合 __fitStage 整体缩放保证不裁切
      const compact = bullets.length > 5 ? ' compact' : '';
      const rows = bullets.length
        ? `<ul class="rows${compact}" style="list-style:none">${bullets
            .map(
              (bullet, index) =>
                `<li class="row"><span class="rownum">${String(index + 1).padStart(2, '0')}</span><span class="rowtext">${escapeHtml(bullet)}</span></li>`,
            )
            .join('')}</ul>
    <div class="narration small clamp" style="margin-top:32px">${narration}</div>`
        : `<p class="narration clamp">${narration}</p>`;
      return `
    <h2>${heading}</h2>
    ${scene.subheading ? `<div class="sub">${escapeHtml(scene.subheading)}</div>` : ''}
    <div class="hairline"></div>
    ${rows}`;
    }

    case 'stat': {
      const [num, label] = scene.bullets;
      return `
    <div class="kicker">${heading}</div>
    <div class="statnum">${escapeHtml(num || '')}</div>
    <div class="rule"></div>
    <div class="statlabel">${escapeHtml(label || narration)}</div>`;
    }

    case 'quote': {
      const [text, attr] = scene.bullets;
      return `
    <div class="kicker">${heading}</div>
    <div class="quotetext">${escapeHtml(text || narration)}</div>
    ${attr ? `<div class="quoteattr">—— ${escapeHtml(attr)}</div>` : ''}
    <div class="narration small clamp" style="margin-top:36px">${narration}</div>`;
    }

    case 'compare': {
      const cols = scene.bullets.map((bullet) => splitBullet(bullet));
      const column = (col: { title: string; text: string }, i: number) =>
        `<div class="col"><div class="coltitle">${escapeHtml(
          col.title || `${i + 1}`,
        )}</div><div class="coltext">${escapeHtml(col.text)}</div></div>`;
      const middle =
        cols.length >= 2
          ? `${column(cols[0], 0)}<div class="vs">VS</div>${column(cols[1], 1)}`
          : column(cols[0] || { title: heading, text: narration }, 0);
      return `
    <h2>${heading}</h2>
    <div class="hairline"></div>
    <div class="compare">${middle}</div>
    <div class="narration small clamp" style="margin-top:40px">${narration}</div>`;
    }

    case 'timeline': {
      const rows = scene.bullets.map((bullet) => {
        const { title: time, text } = splitBullet(bullet);
        return `<div class="tlrow"><span class="tltime">${escapeHtml(time)}</span><span class="tltext">${escapeHtml(text)}</span></div>`;
      });
      return `
    <h2>${heading}</h2>
    <div class="hairline"></div>
    <div class="timeline">${rows.join('')}</div>
    <div class="narration small clamp" style="margin-top:36px">${narration}</div>`;
    }

    case 'steps': {
      const rows = scene.bullets
        .map(
          (bullet, index) =>
            `<li class="row"><span class="rownum">${String(index + 1).padStart(2, '0')}</span><span class="rowtext">${escapeHtml(bullet)}</span></li>`,
        )
        .join('');
      return `
    <div class="kicker">步骤流程</div>
    <h2>${heading}</h2>
    <div class="hairline"></div>
    <ul class="rows" style="list-style:none">${rows}</ul>
    <div class="narration small clamp" style="margin-top:36px">${narration}</div>`;
    }

    case 'summary':
      return `
    <div class="kicker">趋势总结</div>
    <h2>${heading}</h2>
    <div class="hairline"></div>
    <p class="pull clamp">${narration}</p>`;

    case 'outro':
      return `
    <div class="center">
      <div class="kicker">THAT'S TODAY</div>
      <h1>${heading}</h1>
      <div class="rule"></div>
      <div class="narration small clamp">${narration}</div>
      <div class="mastmeta" style="margin-top:60px">数据来源：Hacker News · ${escapeHtml(date)}</div>
    </div>`;

    default:
      return `
    <h2>${heading}</h2>
    <div class="hairline"></div>
    <p class="narration clamp">${narration}</p>`;
  }
}

/** 场景类型 → 章节简写 */
const SCENE_CHAPTER: Record<VideoSceneType, string> = {
  title: '开场',
  bullets: '快讯',
  list: '快讯',
  article: '深讲',
  flash: '快讯',
  stat: '深讲',
  quote: '深讲',
  compare: '深讲',
  timeline: '深讲',
  steps: '深讲',
  summary: '趋势',
  outro: '片尾',
};

interface ChapterSegment {
  label: string;
  sceneCount: number;
  startIndex: number;
}

/** 把场景列表按连续同章节分组 */
function buildChapters(scenes: VideoScene[]): ChapterSegment[] {
  const chapters: ChapterSegment[] = [];
  scenes.forEach((scene, index) => {
    const label = SCENE_CHAPTER[scene.type] || '快讯';
    const last = chapters[chapters.length - 1];
    if (last && last.label === label) {
      last.sceneCount++;
    } else {
      chapters.push({ label, sceneCount: 1, startIndex: index });
    }
  });
  return chapters;
}

/**
 * 底部章节进度条：分段条宽度按章节内场景数加权；
 * 已过章节深色、当前章节橙色按场景进度填充、未到章节浅色，简写标注在条下方。
 */
function renderChaptersBar(scenes: VideoScene[], currentIndex: number): string {
  const chapters = buildChapters(scenes);
  if (!chapters.length) {
    return '';
  }
  const activeIndex = chapters.findIndex(
    (ch) =>
      currentIndex >= ch.startIndex &&
      currentIndex < ch.startIndex + ch.sceneCount,
  );
  const chapterIndex = activeIndex === -1 ? chapters.length - 1 : activeIndex;
  const active = chapters[chapterIndex];
  const inChapterPos = currentIndex - active.startIndex;
  const fillPct = ((inChapterPos + 1) / active.sceneCount) * 100;

  const segs = chapters
    .map((ch, index) => {
      const state =
        index < chapterIndex
          ? ' done'
          : index === chapterIndex
            ? ' active'
            : '';
      const width =
        index === chapterIndex
          ? `<div class="chfill" style="width:${fillPct.toFixed(1)}%"></div>`
          : '';
      return `<div class="chseg${state}" style="flex:${ch.sceneCount}">${width}</div>`;
    })
    .join('');
  const labels = chapters
    .map((ch, index) => {
      const state =
        index < chapterIndex
          ? ' done'
          : index === chapterIndex
            ? ' active'
            : '';
      return `<div class="chlabel${state}" style="flex:${ch.sceneCount}">${ch.label}</div>`;
    })
    .join('');

  return `
  <div class="chapters">
    <div class="chbar">${segs}</div>
    <div class="chlabels">${labels}</div>
  </div>`;
}

function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 拆分"标题|说明"格式的要点，无竖线时整体作为说明 */
function splitBullet(bullet: string): { title: string; text: string } {
  const index = bullet.indexOf('|');
  if (index === -1) {
    return { title: '', text: bullet };
  }
  return {
    title: bullet.slice(0, index).trim(),
    text: bullet.slice(index + 1).trim(),
  };
}
