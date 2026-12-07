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
.narration.small{font-size:32px;color:#57534b;max-width:1200px}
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
`;

export function renderSceneHtml(
  scene: VideoScene,
  date: string,
  sceneIndex?: number,
  sceneTotal?: number,
): string {
  const pageNum =
    sceneIndex && sceneTotal
      ? `<span class="page">${String(sceneIndex).padStart(2, '0')}/${String(sceneTotal).padStart(2, '0')}</span>`
      : '';
  const ghostNum =
    sceneIndex && scene.type !== 'title' && scene.type !== 'outro'
      ? `<div class="ghost">${String(sceneIndex).padStart(2, '0')}</div>`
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
      return `
    <h2>${heading}</h2>
    <div class="hairline"></div>
    <p class="narration clamp">${narration}</p>`;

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

function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
