import { VideoScene, VideoSceneType } from '../video.types';

const ACCENT_BY_TYPE: Record<VideoSceneType, string> = {
  title: '#7c9cff',
  bullets: '#56d3a5',
  list: '#f5a524',
  article: '#ff7a90',
  summary: '#59c2ff',
  outro: '#9aa7c7',
};

const BASE_STYLE = `
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:1920px;height:1080px;overflow:hidden}
body{font-family:'Noto Sans SC','Microsoft YaHei','PingFang SC','Segoe UI',sans-serif;color:#eaf0ff;background:#0b1020}
.stage{position:relative;width:1920px;height:1080px;padding:110px 140px 150px;display:flex;flex-direction:column;justify-content:center;
background:
radial-gradient(900px 600px at 12% 8%, rgba(91,140,255,.30), transparent 60%),
radial-gradient(800px 600px at 88% 92%, rgba(86,211,165,.16), transparent 62%),
linear-gradient(135deg,#0b1020 0%,#111a33 55%,#16213f 100%)}
.topbar{position:absolute;top:64px;left:140px;right:140px;display:flex;justify-content:space-between;font-size:28px;color:#93a4c8}
.brand{font-weight:700;letter-spacing:6px}
.date{letter-spacing:2px}
.accent{position:absolute;left:140px;bottom:96px;width:260px;height:8px;border-radius:4px;background:var(--accent)}
.kicker{font-size:30px;letter-spacing:10px;color:var(--accent);margin-bottom:28px;font-weight:700}
h1{font-size:104px;line-height:1.12;font-weight:800;letter-spacing:2px}
h2{font-size:66px;line-height:1.2;font-weight:800;margin-bottom:44px}
.sub{margin-top:28px;font-size:40px;color:#93a4c8;letter-spacing:2px}
.narration{font-size:42px;line-height:1.62;color:#dbe5ff;max-width:1560px}
.narration.small{font-size:34px;color:#93a4c8;margin-top:18px}
ul{list-style:none}
.bullets li{display:flex;align-items:flex-start;gap:28px;margin-bottom:26px;font-size:38px;line-height:1.35}
.bullets li.compact{font-size:32px;margin-bottom:18px}
.num{flex:0 0 auto;width:56px;height:56px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:28px;font-weight:800;background:rgba(91,140,255,.18);color:#bcd0ff;border:2px solid rgba(91,140,255,.45)}
.list li{position:relative;padding-left:38px;margin-bottom:22px;font-size:40px;line-height:1.35}
.list li::before{content:'';position:absolute;left:6px;top:20px;width:14px;height:14px;border-radius:4px;background:var(--accent)}
.center{display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}
.center h1{font-size:112px}
.outro-footer{margin-top:56px;font-size:30px;color:#93a4c8;letter-spacing:2px}
.clamp{display:-webkit-box;-webkit-line-clamp:5;-webkit-box-orient:vertical;overflow:hidden}
`;

export function renderSceneHtml(scene: VideoScene, date: string): string {
  const accent = ACCENT_BY_TYPE[scene.type] || ACCENT_BY_TYPE.summary;
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<style>${BASE_STYLE}</style>
</head>
<body>
<div class="stage" style="--accent:${accent}">
  <div class="topbar"><span class="brand">Hacknews AI日报</span><span class="date">${escapeHtml(date)}</span></div>
  ${renderBody(scene, date)}
  <div class="accent"></div>
</div>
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
<div class="stage center" style="--accent:${ACCENT_BY_TYPE.title}">
  <div class="kicker">HACKNEWS AI DAILY</div>
  <h1>${escapeHtml(title || 'Hacknews AI日报')}</h1>
  <div class="sub">${escapeHtml(date)} · 今日 ${total} 条精选</div>
  <div class="outro-footer">数据来源：Hacker News</div>
</div>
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
  <div class="center">
    <div class="kicker">HACKNEWS AI DAILY</div>
    <h1>${heading}</h1>
    <div class="sub">${escapeHtml(scene.subheading || date)}</div>
    <div class="narration small clamp">${narration}</div>
  </div>`;

    case 'bullets': {
      const compact = bullets.length > 6 ? 'compact' : '';
      return `
  <h2>${heading}</h2>
  <ul class="bullets">
    ${bullets
      .map(
        (bullet, index) =>
          `<li class="${compact}"><span class="num">${index + 1}</span><span>${escapeHtml(bullet)}</span></li>`,
      )
      .join('')}
  </ul>`;
    }

    case 'list':
      return `
  <h2>${heading}</h2>
  ${
    bullets.length
      ? `<ul class="list">${bullets
          .map((bullet) => `<li>${escapeHtml(bullet)}</li>`)
          .join('')}</ul>`
      : `<p class="narration clamp">${narration}</p>`
  }`;

    case 'article':
      return `
  <h2>${heading}</h2>
  <p class="narration clamp">${narration}</p>`;

    case 'summary':
      return `
  <div class="kicker">趋势总结</div>
  <h2>${heading}</h2>
  <p class="narration clamp">${narration}</p>`;

    case 'outro':
      return `
  <div class="center">
    <h1>${heading}</h1>
    <div class="narration small clamp">${narration}</div>
    <div class="outro-footer">数据来源：Hacker News · ${escapeHtml(date)}</div>
  </div>`;

    default:
      return `
  <h2>${heading}</h2>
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
