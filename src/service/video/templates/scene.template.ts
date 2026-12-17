import { VideoScene, VideoSceneType } from '../video.types';

/** 唯一强调色：HN 橙 */
const ACCENT = '#FF6600';

const BASE_STYLE = `
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:1920px;height:1080px;overflow:hidden}
body{font-family:'Microsoft YaHei','PingFang SC','Noto Sans SC','Segoe UI',sans-serif;color:#141414;background:#f7f4ef}
.serif{font-family:'Times New Roman',Georgia,serif}

/* 报头 masthead：所有页脚信息上移至此，底部中央留白给烧录字幕 */
.masthead{position:absolute;top:0;left:140px;right:140px;height:104px;display:flex;align-items:flex-end;justify-content:space-between;padding-bottom:22px;border-bottom:2px solid #141414;z-index:2}
.brand{display:flex;align-items:center;gap:20px;font-size:27px;font-weight:800;letter-spacing:7px}
.brand::before{content:'';width:16px;height:16px;background:${ACCENT}}
.mastmeta{font-family:'Times New Roman',Georgia,serif;font-size:27px;letter-spacing:2px;color:#141414}
.mastmeta .page{color:${ACCENT};font-weight:700}

.content{position:absolute;top:104px;left:140px;right:140px;bottom:168px;display:flex;flex-direction:column;justify-content:center;z-index:1}
.fit{width:100%}

/* 幽灵序号：超大衬线数字，杂志页码感 */
.ghost{position:absolute;top:96px;right:120px;font-family:'Times New Roman',Georgia,serif;font-style:italic;font-size:300px;line-height:1;color:#e7e1d6;z-index:0;user-select:none}

.kicker{font-size:26px;letter-spacing:14px;color:${ACCENT};font-weight:800;margin-bottom:40px}
h1{font-size:150px;line-height:1.08;font-weight:800;letter-spacing:2px}
h2{font-size:88px;line-height:1.12;font-weight:800}
.rule{width:130px;height:6px;background:${ACCENT};margin:46px 0}
.hairline{height:1px;background:rgba(20,20,20,.85);margin:40px 0 48px}
.sub{font-size:38px;color:#141414;letter-spacing:1px}
.muted{color:#57534b}
.narration{font-size:42px;line-height:1.68;color:#141414;max-width:1460px}
.narration.small{font-size:32px;color:#57534b;max-width:1200px;text-wrap:balance}
.clamp{display:-webkit-box;-webkit-line-clamp:5;-webkit-box-orient:vertical;overflow:hidden}

/* 编号行：衬线大数字 + hairline 分隔，取代圆点徽章 */
.rows{border-top:1px solid rgba(20,20,20,.85)}
.row{display:flex;align-items:baseline;gap:46px;padding:32px 0;border-bottom:1px solid rgba(20,20,20,.25)}
.rownum{font-family:'Times New Roman',Georgia,serif;font-style:italic;font-size:58px;line-height:1;color:${ACCENT};flex:0 0 96px}
.rowtext{font-size:38px;line-height:1.42;font-weight:600}
.rows.compact .row{padding:22px 0}
.rows.compact .rowtext{font-size:32px}

/* 拉引：橙色左竖线 + 大字 */
.pull{border-left:10px solid ${ACCENT};padding-left:52px;font-size:50px;line-height:1.6;font-weight:600;max-width:1500px}

.center{align-items:center;text-align:center}
.center h1{font-size:120px}
.center .rule{margin:46px auto}

/* 大数字版式：巨大衬线数字 + 含义说明 */
.statnum{font-family:'Times New Roman',Georgia,serif;font-style:italic;font-size:320px;line-height:.95;color:${ACCENT}}
.statlabel{font-size:46px;line-height:1.45;font-weight:600;margin-top:34px}

/* 引言版式：橙色竖线 + 斜体衬线引文 */
.quotetext{border-left:10px solid ${ACCENT};padding-left:52px;font-family:'Times New Roman',Georgia,serif;font-style:italic;font-size:60px;line-height:1.5;font-weight:700;max-width:1500px}
.quoteattr{margin-top:38px;font-size:32px;color:#57534b;letter-spacing:1px}

/* 对比版式：左右两栏 + 中央 VS */
.compare{display:flex;gap:56px;align-items:stretch}
.compare .col{flex:1;border-top:2px solid #141414;padding-top:30px}
.compare .coltitle{font-size:46px;font-weight:800;margin-bottom:18px}
.compare .coltext{font-size:32px;line-height:1.5;color:#57534b}
.compare .vs{align-self:center;font-family:'Times New Roman',Georgia,serif;font-style:italic;font-size:72px;font-weight:700;color:${ACCENT}}

/* 时间线版式：橙色圆点 + 衬线时间 + 事件 */
.tlrow{display:flex;gap:44px;align-items:baseline;padding:30px 0;border-bottom:1px solid rgba(20,20,20,.25)}
.tlrow:first-child{border-top:1px solid rgba(20,20,20,.85)}
.tltime{font-family:'Times New Roman',Georgia,serif;font-style:italic;font-size:42px;line-height:1;color:${ACCENT};flex:0 0 300px}
.tltext{font-size:36px;line-height:1.45;font-weight:600}
.tlrow::before{content:'';width:14px;height:14px;background:${ACCENT};border-radius:50%;flex:0 0 14px;align-self:center}

/* 章节进度条：底部分段条 + 章节简写，字幕净空区之上留白，条带压在最底边 */
.chapters{position:absolute;left:140px;right:140px;bottom:10px;z-index:3}
.chbar{display:flex;gap:5px;height:7px;margin-bottom:8px}
.chseg{position:relative;background:#e7e1d6;border-radius:2px;overflow:hidden;flex:1}
.chseg.done{background:rgba(20,20,20,.55)}
.chfill{position:absolute;left:0;top:0;bottom:0;background:${ACCENT}}
.chlabels{display:flex;gap:5px}
.chlabel{flex:1;text-align:center;font-size:19px;font-weight:700;letter-spacing:5px;text-indent:5px;color:#b8b0a1}
.chlabel.done{color:#141414}
.chlabel.active{color:${ACCENT}}
`;

export function renderSceneHtml(
  scene: VideoScene,
  date: string,
  sceneIndex?: number,
  sceneTotal?: number,
  scenes?: VideoScene[],
): string {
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

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<style>${BASE_STYLE}</style>
</head>
<body>
<div class="stage">
  ${ghostNum}
  <div class="masthead">
    <div class="brand">Hacknews AI日报</div>
    <div class="mastmeta">${escapeHtml(date)}${pageNum ? `&nbsp;&nbsp;·&nbsp;&nbsp;${pageNum}` : ''}</div>
  </div>
  <div class="content"><div class="fit">${renderBody(scene, date)}</div></div>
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
): string {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<style>${BASE_STYLE}</style>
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
