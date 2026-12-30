function escapeHtml(value: string): string {
  return (value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** B站封面文案（由 P8 阶段的 LLM 生成或规则兜底） */
export interface BilibiliCoverCopy {
  /** 主标题：8~16 字，讲当天最重磅新闻 */
  headline: string;
  /** 副标题：交代日期与次看点，≤ 24 字 */
  subline: string;
  /** 亮点标签：2~4 个短词，来自当期新闻关键词 */
  tags: string[];
}

/**
 * 渲染 B站投稿封面（1920×1080，16:9）。
 * 视觉沿用 hn-newsprint 期刊风：暖白纸底、HN 橙锚点、纯无衬线、无斜体。
 *
 * B站手机端信息流会对封面按中央 4:3 区域自动裁剪（1920×1080 → 中央 1440×1080），
 * 因此所有核心信息（品牌、日期、主标题、副标题、标签、徽标）都必须落在
 * 左右各 240px 之外的中央安全区内；左右边距只放装饰元素，
 * 桌面端 16:9 完整展示时用于填充版面，手机端裁剪后自然消失、不影响阅读。
 */
export function renderBilibiliCoverHtml(
  copy: BilibiliCoverCopy,
  date: string,
  total: number,
): string {
  const headline = escapeHtml(copy.headline || 'Hacknews AI日报');
  const subline = escapeHtml(copy.subline || `${date} · 今日 ${total} 条精选`);
  const tagsHtml = copy.tags?.length
    ? `<div class="tags">${copy.tags
        .slice(0, 4)
        .map((tag) => `<span class="tag">${escapeHtml(tag)}</span>`)
        .join('')}</div>`
    : '';
  // 主标题按字长分档缩小字号，长标题（含英文专名、数字）也能完整展示
  const headlineLength = [...(copy.headline || '')].length;
  const headlineClass =
    headlineLength <= 12
      ? ''
      : headlineLength <= 18
        ? ' headline-mid'
        : ' headline-long';

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<style>
*{margin:0;padding:0;box-sizing:border-box}
body{width:1920px;height:1080px;overflow:hidden;font-family:'Noto Sans SC','Microsoft YaHei','PingFang SC','Segoe UI',sans-serif;color:#171513;background:#f7f2e8;-webkit-font-smoothing:antialiased}
.cover{position:relative;width:1920px;height:1080px;background:
  linear-gradient(180deg,#fbf7ee 0%,#f7f2e8 42%,#f3ecdd 100%)}
.cover::before{content:'';position:absolute;top:0;left:0;right:0;height:14px;background:#f25c05}
.cover::after{content:'';position:absolute;bottom:0;left:0;right:0;height:14px;background:#171513}
/* 中央 4:3 安全区（x:240~1680）：核心信息全部约束在此，B站手机端 4:3 自动裁剪后完整可见 */
.safe{position:absolute;left:240px;right:240px;top:0;bottom:0;z-index:2;display:flex;flex-direction:column;padding:0 32px}
.topbar{display:flex;align-items:center;justify-content:space-between;padding:44px 0 0}
.brand{display:flex;align-items:center;gap:16px;font-size:40px;font-weight:900;letter-spacing:2px}
.brand::before{content:'';width:26px;height:26px;background:#f25c05;border-radius:4px}
.datechip{font-size:34px;font-weight:700;color:#5f594f;background:#fffdf8;border:1px solid rgba(23,21,19,.14);border-radius:999px;padding:10px 30px}
.main{flex:1;display:flex;flex-direction:column;justify-content:center;min-height:0}
.fit{display:flex;flex-direction:column;align-items:flex-start}
.kicker{font-size:34px;font-weight:900;letter-spacing:8px;color:#fff;background:#f25c05;border-radius:8px;padding:12px 26px}
.headline{font-size:150px;line-height:1.16;font-weight:900;letter-spacing:-2px;margin:44px 0 0;max-width:1376px}
.headline-mid{font-size:120px}
.headline-long{font-size:100px}
.rule{width:220px;height:14px;background:#f25c05;border-radius:7px;margin:48px 0}
.subline{font-size:56px;font-weight:700;color:#3d3831;letter-spacing:1px}
.tags{display:flex;gap:22px;margin-top:40px;flex-wrap:wrap}
.tag{font-size:40px;font-weight:800;color:#b34a08;background:#fff0e4;border:2px solid rgba(242,92,5,.45);border-radius:999px;padding:14px 34px}
.pick{position:absolute;right:32px;bottom:64px;z-index:2;font-size:38px;font-weight:800;color:#f7f2e8;background:#171513;border-radius:12px;padding:16px 34px;letter-spacing:2px}
/* 左右 240px 装饰边距：仅桌面 16:9 完整视图可见，手机 4:3 裁剪后不出现 */
.margin-l{position:absolute;left:0;top:0;bottom:0;width:240px;z-index:1;display:flex;flex-direction:column;align-items:center;justify-content:space-between;padding:96px 0 120px}
.margin-l .vtext{writing-mode:vertical-rl;font-size:30px;font-weight:800;letter-spacing:12px;color:rgba(23,21,19,.32)}
.margin-l .vbar{width:14px;height:220px;background:#f25c05;border-radius:7px}
.margin-r{position:absolute;right:0;top:0;bottom:0;width:240px;z-index:1;display:flex;flex-direction:column;align-items:center;justify-content:center}
.margin-r .ghost{font-size:200px;font-weight:900;line-height:1;color:rgba(242,92,5,.12);letter-spacing:-8px;user-select:none}
.margin-r .ghost-sub{margin-top:28px;writing-mode:vertical-rl;font-size:26px;font-weight:800;letter-spacing:10px;color:rgba(242,92,5,.35)}
</style>
</head>
<body>
<div class="cover">
  <div class="margin-l">
    <div class="vbar"></div>
    <div class="vtext">HACKNEWS AI DAILY</div>
    <div class="vbar"></div>
  </div>
  <div class="safe">
    <div class="topbar">
      <div class="brand">Hacknews AI日报</div>
      <div class="datechip">${escapeHtml(date)}</div>
    </div>
    <div class="main"><div class="fit">
      <div class="kicker">HACKNEWS AI DAILY</div>
      <h1 class="headline${headlineClass}">${headline}</h1>
      <div class="rule"></div>
      <div class="subline">${subline}</div>
      ${tagsHtml}
    </div></div>
    <div class="pick">今日 ${total} 条精选</div>
  </div>
  <div class="margin-r">
    <div class="ghost">AI</div>
    <div class="ghost-sub">DAILY DIGEST</div>
  </div>
</div>
<script>window.__fitStage = function () {
  var main = document.querySelector('.main');
  var fit = document.querySelector('.fit');
  if (!main || !fit) return;
  fit.style.transform = 'none';
  var avail = main.clientHeight;
  var need = fit.offsetHeight;
  if (need > avail && need > 0) {
    var scale = avail / need;
    fit.style.transformOrigin = 'left center';
    fit.style.transform = 'scale(' + scale.toFixed(4) + ')';
  }
};</script>
</body>
</html>`;
}
