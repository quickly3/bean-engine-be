import { VideoScene, VideoSceneType } from '../video.types';

/** 唯一强调色：HN 橙 */
const ACCENT = '#FF6600';

const BASE_STYLE = `
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:1920px;height:1080px;overflow:hidden}
body{font-family:'Noto Sans SC','Microsoft YaHei','PingFang SC','Segoe UI',sans-serif;color:#141414;background:#f7f4ef}
.serif{font-family:'Noto Serif SC','Songti SC','SimSun',serif;font-style:normal}

/* 报头 masthead：所有页脚信息上移至此，底部中央留白给烧录字幕 */
.masthead{position:absolute;top:0;left:140px;right:140px;height:104px;display:flex;align-items:flex-end;justify-content:space-between;padding-bottom:22px;border-bottom:2px solid #141414;z-index:2}
.brand{display:flex;align-items:center;gap:20px;font-size:27px;font-weight:800;letter-spacing:7px}
.brand::before{content:'';width:16px;height:16px;background:${ACCENT}}
.mastmeta{font-family:'Noto Sans SC','Microsoft YaHei',sans-serif;font-size:27px;letter-spacing:2px;color:#141414}
.mastmeta .page{color:${ACCENT};font-weight:700}

.content{position:absolute;top:104px;left:140px;right:140px;bottom:168px;display:flex;flex-direction:column;justify-content:center;z-index:1}
.fit{width:100%}

/* 幽灵序号：超大衬线数字，杂志页码感 */
.ghost{position:absolute;top:96px;right:120px;font-family:'Noto Sans SC','Microsoft YaHei',sans-serif;font-style:normal;font-weight:800;font-size:300px;line-height:1;color:#e7e1d6;z-index:0;user-select:none}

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
.rownum{font-family:'Noto Sans SC','Microsoft YaHei',sans-serif;font-style:normal;font-weight:800;font-size:58px;line-height:1;color:${ACCENT};flex:0 0 96px}
.rowtext{font-size:38px;line-height:1.42;font-weight:600}
.rows.compact .row{padding:22px 0}
.rows.compact .rowtext{font-size:32px}

/* 拉引：橙色左竖线 + 大字 */
.pull{border-left:10px solid ${ACCENT};padding-left:52px;font-size:50px;line-height:1.6;font-weight:600;max-width:1500px}

/* 趋势总结版式：顶部标题 + 核心判断 + 支撑信号卡片 */
.sumhead{display:flex;flex-direction:column;gap:10px;margin-bottom:26px}
.sumlead{border-left:10px solid ${ACCENT};background:#fff;padding:24px 32px;font-size:40px;line-height:1.45;font-weight:800;margin-bottom:24px}
.sumgrid{display:grid;grid-template-columns:repeat(2,1fr);gap:18px 30px}
.sumcard{display:flex;gap:18px;align-items:baseline;border-top:2px solid #141414;padding-top:16px}
.sumidx{font-family:'Noto Sans SC','Microsoft YaHei',sans-serif;font-style:normal;font-weight:800;font-size:26px;color:${ACCENT};flex:0 0 38px}
.sumtext{font-size:27px;line-height:1.42;font-weight:600}
.sumgrid.dense .sumtext{font-size:24px}

.center{align-items:center;text-align:center}
.center h1{font-size:120px}
.center .rule{margin:46px auto}

/* 大数字版式：左侧主数字与含义，右侧支撑要点 */
.statwrap{display:flex;gap:56px;align-items:stretch;width:100%}
.statwrap.single .statmain{flex:1;max-width:1100px}
.statmain{flex:0 0 46%;display:flex;flex-direction:column;justify-content:center;border-top:4px solid #141414;padding-top:28px}
.statkicker{font-size:24px;letter-spacing:6px;color:${ACCENT};font-weight:800;margin-bottom:18px}
.statsub{font-size:26px;color:#57534b;margin-bottom:18px}
.statnum{font-family:'Noto Sans SC','Microsoft YaHei',sans-serif;font-style:normal;font-weight:800;font-size:168px;line-height:1.02;color:${ACCENT};letter-spacing:-2px;word-break:break-word}
.statnum.long{font-size:116px}
.statnum.xlong{font-size:88px}
.statlabel{font-size:38px;line-height:1.45;font-weight:700;margin-top:26px}
.statside{flex:1;background:#fff;border:1px solid rgba(20,20,20,.18);border-left:8px solid ${ACCENT};padding:26px 34px;display:flex;flex-direction:column;justify-content:center}
.statdetail{display:flex;gap:18px;align-items:baseline;padding:20px 0;border-bottom:1px solid rgba(20,20,20,.18)}
.statdetail:last-child{border-bottom:none}
.statidx{font-family:'Noto Sans SC','Microsoft YaHei',sans-serif;font-style:normal;font-weight:800;font-size:26px;color:${ACCENT};flex:0 0 40px}
.stattext{font-size:29px;line-height:1.45;font-weight:600}

/* 引言版式：左侧引文与说话人，右侧背景要点 */
.quotewrap{display:flex;gap:56px;align-items:stretch;width:100%}
.quotewrap.single .quotemain{flex:1;max-width:1250px}
.quotemain{flex:0 0 52%;display:flex;flex-direction:column;justify-content:center;border-top:4px solid #141414;padding-top:28px}
.quotetext{border-left:10px solid ${ACCENT};padding-left:44px;font-family:'Noto Sans SC','Microsoft YaHei',sans-serif;font-style:normal;font-size:48px;line-height:1.5;font-weight:700;max-width:900px}
.quoteattr{margin-top:30px;font-size:30px;color:#57534b;letter-spacing:1px;font-weight:600}
.quoteside{flex:1;background:#fff;border:1px solid rgba(20,20,20,.18);border-left:8px solid ${ACCENT};padding:26px 34px;display:flex;flex-direction:column;justify-content:center}
.quotesidetitle{font-size:22px;letter-spacing:5px;font-weight:800;color:${ACCENT};margin-bottom:8px}
.quotedetail{display:flex;gap:18px;align-items:baseline;padding:18px 0;border-bottom:1px solid rgba(20,20,20,.18)}
.quotedetail:last-child{border-bottom:none}
.quotedetail .statidx{flex:0 0 36px}
.quotedetail .stattext{font-size:27px;line-height:1.45;font-weight:600}

/* 对比版式：左右两栏 + 中央 VS */
.compare{display:flex;gap:56px;align-items:stretch}
.compare .col{flex:1;border-top:2px solid #141414;padding-top:30px}
.compare .coltitle{font-size:46px;font-weight:800;margin-bottom:18px}
.compare .coltext{font-size:32px;line-height:1.5;color:#57534b}
.compare .vs{align-self:center;font-family:'Noto Sans SC','Microsoft YaHei',sans-serif;font-style:normal;font-size:64px;font-weight:800;color:${ACCENT}}

/* 时间线版式：橙色圆点 + 衬线时间 + 事件 */
.tlrow{display:flex;gap:44px;align-items:baseline;padding:30px 0;border-bottom:1px solid rgba(20,20,20,.25)}
.tlrow:first-child{border-top:1px solid rgba(20,20,20,.85)}
.tltime{font-family:'Noto Sans SC','Microsoft YaHei',sans-serif;font-style:normal;font-weight:700;font-size:40px;line-height:1;color:${ACCENT};flex:0 0 300px}
.tltext{font-size:36px;line-height:1.45;font-weight:600}
.tlrow::before{content:'';width:14px;height:14px;background:${ACCENT};border-radius:50%;flex:0 0 14px;align-self:center}

/* 双栏快讯卡：article/flash 的两列编号卡片，替代单列长列表 */
.briefgrid{display:grid;grid-template-columns:repeat(2,1fr);gap:18px 34px;border-top:1px solid rgba(20,20,20,.85);padding-top:22px}
.briefcard{display:flex;align-items:baseline;gap:18px;border-bottom:1px solid rgba(20,20,20,.22);padding:14px 0}
.briefnum{font-family:'Noto Sans SC','Microsoft YaHei',sans-serif;font-style:normal;font-weight:800;font-size:36px;line-height:1;color:${ACCENT};flex:0 0 54px}
.brieftext{font-size:29px;line-height:1.42;font-weight:600}
.briefgrid.dense .briefcard{padding:10px 0}
.briefgrid.dense .briefnum{font-size:32px;flex-basis:46px}
.briefgrid.dense .brieftext{font-size:25px;line-height:1.38}

/* 便当格卡片版式：首卡强调，其余两列卡片 */
.bentogrid{display:grid;grid-template-columns:repeat(2,1fr);gap:22px}
.bentocard{border:2px solid #141414;background:#fff;padding:24px 28px;display:flex;flex-direction:column;gap:12px}
.bentocard.featured{grid-column:1 / -1;background:#141414}
.bentokicker{font-size:22px;font-weight:800;letter-spacing:4px;color:${ACCENT}}
.bentotext{font-size:29px;line-height:1.42;font-weight:600}
.bentocard.featured .bentotext{color:#f7f4ef;font-size:33px}
.bentogrid.dense .bentocard{padding:18px 22px;gap:8px}
.bentogrid.dense .bentotext{font-size:25px}

/* 指标卡版式：3~4 个大数字指标卡 */
.metricgrid{display:grid;gap:24px}
.metricgrid.cols3{grid-template-columns:repeat(3,1fr)}
.metricgrid.cols4{grid-template-columns:repeat(2,1fr)}
.metriccard{border-top:4px solid #141414;background:#fff;padding:24px 28px 26px;display:flex;flex-direction:column;gap:10px}
.metricvalue{font-family:'Noto Sans SC','Microsoft YaHei',sans-serif;font-style:normal;font-size:58px;line-height:1.05;font-weight:800;color:${ACCENT}}
.metriclabel{font-size:30px;line-height:1.3;font-weight:800}
.metricdesc{font-size:24px;line-height:1.45;color:#57534b}

/* 字段表版式：左字段右内容 */
.facttable{border-top:2px solid #141414}
.factrow{display:flex;gap:36px;align-items:baseline;padding:20px 0;border-bottom:1px solid rgba(20,20,20,.25)}
.factkey{flex:0 0 300px;font-size:28px;font-weight:800;color:${ACCENT};letter-spacing:2px}
.factval{font-size:30px;line-height:1.4;font-weight:600}
.facttable.dense .factrow{padding:12px 0}
.facttable.dense .factkey{font-size:24px;flex-basis:260px}
.facttable.dense .factval{font-size:26px}

/* 清单版式：带对勾的卡片清单 */
.checkgrid{display:grid;grid-template-columns:repeat(2,1fr);gap:22px}
.checkcard{display:flex;gap:20px;border:1.5px solid rgba(20,20,20,.35);background:#fff;padding:22px 26px}
.checkcard.wide{grid-column:1 / -1}
.checkmark{flex:0 0 44px;height:44px;border-radius:50%;background:${ACCENT};color:#fff;font-size:26px;font-weight:800;display:flex;align-items:center;justify-content:center;line-height:1}
.checkbody{display:flex;flex-direction:column;gap:8px}
.checktitle{font-size:28px;font-weight:800;line-height:1.3}
.checkdesc{font-size:24px;line-height:1.45;color:#57534b}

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
  const bullets = scene.bullets || [];

  switch (scene.type) {
    case 'title':
      return `
    <div class="kicker">HACKNEWS AI DAILY</div>
    <h1>${heading}</h1>
    <div class="rule"></div>
    <div class="sub">${escapeHtml(scene.subheading || date)}</div>`;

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
        : ''
    }`;

    case 'article':
    case 'flash': {
      // 边听边读：新闻场景主内容在 bullets（画面要点），narration 仅以底部烧录字幕呈现；
      // 双栏编号卡片排版，要点超过 6 条时收紧字号，配合 __fitStage 整体缩放保证不裁切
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
