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
<div class="stage scene-${escapeHtml(scene.type)}">
  ${ghostNum}
  <div class="masthead">
    <div class="brand">Hacknews AI日报</div>
    <div class="mastmeta">${escapeHtml(date)}${pageNum ? `&nbsp;&nbsp;·&nbsp;&nbsp;${pageNum}` : ''}</div>
  </div>
  <div class="content"><div class="fit">${body}</div></div>
  ${chaptersHtml}
</div>
<script>
/* 内容超出可用高度时先启用紧凑样式，仍放不下才整体等比缩小，尽量保住字号 */
window.__fitStage = function () {
  var content = document.querySelector('.content');
  var fit = document.querySelector('.fit');
  if (!content || !fit) return;
  fit.classList.remove('fit-compact');
  fit.style.transform = 'none';
  var avail = content.clientHeight;
  var need = fit.offsetHeight;
  if (need > avail && need > 0) {
    fit.classList.add('fit-compact');
    need = fit.offsetHeight;
  }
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
<div class="stage scene-title">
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
  fit.classList.remove('fit-compact');
  fit.style.transform = 'none';
  var avail = content.clientHeight;
  var need = fit.offsetHeight;
  if (need > avail && need > 0) {
    fit.classList.add('fit-compact');
    need = fit.offsetHeight;
  }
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
  const bullets = scene.bullets || [];

  switch (scene.type) {
    case 'title':
      return `
    <div class="center">
      <div class="kicker">HACKNEWS AI DAILY</div>
      <h1>${heading}</h1>
      <div class="rule"></div>
      <div class="sub">${escapeHtml(scene.subheading || date)}</div>
    </div>`;

    case 'bullets': {
      const compact = bullets.length > 6 ? ' compact' : '';
      const twoCol = bullets.length > 5 ? ' two-col' : '';
      return `
    <h2>${heading}</h2>
    <div class="hairline"></div>
    <ul class="rows${compact}${twoCol}" style="list-style:none">
      ${bullets
        .map(
          (bullet, index) =>
            `<li class="row"><span class="rownum">${String(index + 1).padStart(2, '0')}</span><span class="rowtext">${escapeHtml(bullet)}</span></li>`,
        )
        .join('')}
    </ul>`;
    }

    case 'list': {
      const twoCol = bullets.length > 5 ? ' two-col' : '';
      return `
    <h2>${heading}</h2>
    <div class="hairline"></div>
    ${
      bullets.length
        ? `<ul class="rows${twoCol}" style="list-style:none">${bullets
            .map(
              (bullet, index) =>
                `<li class="row"><span class="rownum">${String(index + 1).padStart(2, '0')}</span><span class="rowtext">${escapeHtml(bullet)}</span></li>`,
            )
            .join('')}</ul>`
        : ''
    }`;
    }

    case 'article':
    case 'flash': {
      // 边听边读：新闻场景主内容在 bullets（画面要点），narration 仅以底部烧录字幕呈现；
      // 双栏编号卡片排版，要点超过 6 条时收紧字号，配合 __fitStage 紧凑模式保证不裁切
      const dense = bullets.length > 6 ? ' dense' : '';
      const cards = bullets.length
        ? `<div class="briefgrid${dense}">${bullets
            .map(
              (bullet, index) =>
                `<div class="briefcard"><span class="briefnum">${String(index + 1).padStart(2, '0')}</span><span class="brieftext">${escapeHtml(bullet)}</span></div>`,
            )
            .join('')}</div>`
        : '';
      return `
    <h2>${heading}</h2>
    ${scene.subheading ? `<div class="sub">${escapeHtml(scene.subheading)}</div>` : ''}
    <div class="hairline"></div>
    ${cards}`;
    }

    case 'stat': {
      const [num, label, ...details] = scene.bullets;
      const numLength = [...(num || '')].length;
      const numClass = numLength > 10 ? ' xlong' : numLength > 7 ? ' long' : '';
      const detailsHtml = details.length
        ? `<div class="statside">${details
            .map(
              (detail, index) =>
                `<div class="statdetail"><span class="statidx">${String(index + 1).padStart(2, '0')}</span><span class="stattext">${escapeHtml(detail)}</span></div>`,
            )
            .join('')}</div>`
        : '';
      return `
    <div class="statwrap${details.length ? '' : ' single'}">
      <div class="statmain">
        <div class="statkicker">${heading}</div>
        ${scene.subheading ? `<div class="statsub">${escapeHtml(scene.subheading)}</div>` : ''}
        <div class="statnum${numClass}">${escapeHtml(num || '')}</div>
        <div class="rule"></div>
        <div class="statlabel">${escapeHtml(label || '')}</div>
      </div>
      ${detailsHtml}
    </div>`;
    }

    case 'quote': {
      const [text, attr, ...details] = scene.bullets;
      const detailsHtml = details.length
        ? `<div class="quoteside"><div class="quotesidetitle">背景与要点</div>${details
            .map(
              (detail, index) =>
                `<div class="quotedetail"><span class="statidx">${String(index + 1).padStart(2, '0')}</span><span class="stattext">${escapeHtml(detail)}</span></div>`,
            )
            .join('')}</div>`
        : '';
      return `
    <div class="quotewrap${details.length ? '' : ' single'}">
      <div class="quotemain">
        <div class="kicker">${heading}</div>
        ${scene.subheading ? `<div class="sub" style="margin-bottom:26px">${escapeHtml(scene.subheading)}</div>` : ''}
        <div class="quotetext">${escapeHtml(text || '')}</div>
        ${attr ? `<div class="quoteattr">—— ${escapeHtml(attr)}</div>` : ''}
      </div>
      ${detailsHtml}
    </div>`;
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
          : column(cols[0] || { title: heading, text: '' }, 0);
      return `
    <h2>${heading}</h2>
    <div class="hairline"></div>
    <div class="compare">${middle}</div>`;
    }

    case 'timeline': {
      const rows = scene.bullets.map((bullet) => {
        const { title: time, text } = splitBullet(bullet);
        return `<div class="tlrow"><span class="tltime">${escapeHtml(time)}</span><span class="tltext">${escapeHtml(text)}</span></div>`;
      });
      return `
    <h2>${heading}</h2>
    <div class="hairline"></div>
    <div class="timeline">${rows.join('')}</div>`;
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
    <ul class="rows" style="list-style:none">${rows}</ul>`;
    }

    case 'bento': {
      const featured = bullets.length === 5 ? ' featured' : '';
      const dense = bullets.length > 5 ? ' dense' : '';
      const cards = bullets
        .map((bullet, index) => {
          const { title: kicker, text } = splitBullet(bullet);
          return `<div class="bentocard${index === 0 ? featured : ''}"><div class="bentokicker">${escapeHtml(kicker)}</div><div class="bentotext">${escapeHtml(text)}</div></div>`;
        })
        .join('');
      return `
    <h2>${heading}</h2>
    ${scene.subheading ? `<div class="sub">${escapeHtml(scene.subheading)}</div>` : ''}
    <div class="hairline"></div>
    <div class="bentogrid${dense}">${cards}</div>`;
    }

    case 'metrics': {
      const cols = bullets.length === 3 ? 'cols3' : 'cols4';
      const cards = bullets
        .map((bullet) => {
          const [value, label, desc] = splitFields(bullet, 3);
          return `<div class="metriccard"><div class="metricvalue">${escapeHtml(value)}</div><div class="metriclabel">${escapeHtml(label)}</div>${desc ? `<div class="metricdesc">${escapeHtml(desc)}</div>` : ''}</div>`;
        })
        .join('');
      return `
    <h2>${heading}</h2>
    ${scene.subheading ? `<div class="sub">${escapeHtml(scene.subheading)}</div>` : ''}
    <div class="hairline"></div>
    <div class="metricgrid ${cols}">${cards}</div>`;
    }

    case 'factsheet': {
      const dense = bullets.length > 6 ? ' dense' : '';
      const rows = bullets
        .map((bullet) => {
          const { title: key, text } = splitBullet(bullet);
          return `<div class="factrow"><div class="factkey">${escapeHtml(key)}</div><div class="factval">${escapeHtml(text)}</div></div>`;
        })
        .join('');
      return `
    <h2>${heading}</h2>
    ${scene.subheading ? `<div class="sub">${escapeHtml(scene.subheading)}</div>` : ''}
    <div class="hairline"></div>
    <div class="facttable${dense}">${rows}</div>`;
    }

    case 'checklist': {
      const cards = bullets
        .map((bullet, index) => {
          const { title, text } = splitBullet(bullet);
          const wide =
            bullets.length % 2 === 1 && index === bullets.length - 1
              ? ' wide'
              : '';
          return `<div class="checkcard${wide}"><div class="checkmark">✓</div><div class="checkbody"><div class="checktitle">${escapeHtml(title)}</div><div class="checkdesc">${escapeHtml(text)}</div></div></div>`;
        })
        .join('');
      return `
    <h2>${heading}</h2>
    ${scene.subheading ? `<div class="sub">${escapeHtml(scene.subheading)}</div>` : ''}
    <div class="hairline"></div>
    <div class="checkgrid">${cards}</div>`;
    }

    case 'summary': {
      const [lead, ...points] = scene.bullets;
      const pointsHtml = points.length
        ? `<div class="sumgrid${points.length > 4 ? ' dense' : ''}">${points
            .map(
              (point, index) =>
                `<div class="sumcard"><span class="sumidx">${String(index + 1).padStart(2, '0')}</span><span class="sumtext">${escapeHtml(point)}</span></div>`,
            )
            .join('')}</div>`
        : '';
      return `
    <div class="sumhead">
      <div class="kicker" style="margin-bottom:0">趋势总结</div>
      <h2>${heading}</h2>
      ${scene.subheading ? `<div class="sub">${escapeHtml(scene.subheading)}</div>` : ''}
    </div>
    ${lead ? `<div class="sumlead">${escapeHtml(lead)}</div>` : ''}
    ${pointsHtml}`;
    }

    case 'outro':
      return `
    <div class="center">
      <div class="kicker">THAT'S TODAY</div>
      <h1>${heading}</h1>
      <div class="rule"></div>
      <div class="mastmeta" style="margin-top:60px">数据来源：Hacker News · ${escapeHtml(date)}</div>
    </div>`;

    default:
      return `
    <h2>${heading}</h2>
    <div class="hairline"></div>`;
  }
}

/** 场景类型 → 章节简写 */
const SCENE_CHAPTER: Record<VideoSceneType, string> = {
  title: '开场',
  bullets: '快讯',
  list: '快讯',
  article: '快讯',
  flash: '快讯',
  stat: '快讯',
  quote: '快讯',
  compare: '快讯',
  timeline: '快讯',
  steps: '快讯',
  bento: '快讯',
  metrics: '快讯',
  factsheet: '快讯',
  checklist: '快讯',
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

/** 按竖线拆分固定字段数，不足补空字符串 */
function splitFields(bullet: string, count: number): string[] {
  const parts = String(bullet ?? '')
    .split('|')
    .map((part) => part.trim());
  while (parts.length < count) {
    parts.push('');
  }
  return parts.slice(0, count);
}
