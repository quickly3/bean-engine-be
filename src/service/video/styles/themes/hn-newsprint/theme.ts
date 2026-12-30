/**
 * hn-newsprint 主题样式表：HackerNews 报纸印刷风（无衬线编辑风改版）。
 * 以 HN 橙为品牌色，按场景类型分配蓝 / 青 / 琥珀 / 紫 / 莓红等编辑强调色，
 * 纸感暖白底 + 近黑正文 + 无衬线粗体层级；全站禁用斜体，底部保留字幕净空。
 */
export const THEME_CSS = `
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:1920px;height:1080px;overflow:hidden}
body{font-family:'Noto Sans SC','Microsoft YaHei','PingFang SC','Segoe UI',sans-serif;color:#171513;background:#f7f2e8;-webkit-font-smoothing:antialiased}
/* 统一禁用斜体：强调只靠字重、字号与主题色 */
em,i,address,cite,var,dfn{font-style:normal}
b,strong{font-weight:800}
small{font-size:.84em;color:#726b5f}
ul,ol{list-style:none}
hr{border:0}

/* 舞台与配色变量：复用的编辑色板，各场景通过 --accent 切换主强调色 */
.stage{
  --orange:#f25c05;--orange-soft:#fff0e4;
  --blue:#235b9e;--blue-soft:#edf4fc;
  --teal:#0f766e;--teal-soft:#e8f5f2;
  --amber:#ad6710;--amber-soft:#fbf1df;
  --berry:#ad365f;--berry-soft:#fceef4;
  --violet:#5949b8;--violet-soft:#f0edfb;
  --ink:#171513;--muted:#5f594f;--paper:#f7f2e8;--paper-2:#fffdf8;
  --accent:var(--orange);--accent-soft:var(--orange-soft);
  position:relative;width:1920px;height:1080px;overflow:hidden;
  background:
    radial-gradient(920px 520px at 90% -8%, var(--accent-soft) 0%, rgba(255,255,255,0) 70%),
    linear-gradient(180deg,#faf7f0 0%, #f3ede2 100%);
}
.stage::before{content:'';position:absolute;top:0;left:0;right:0;height:8px;background:var(--accent);z-index:4}

/* 场景类型 → 强调色：同一视频内形成有节奏的色彩变化，报头与品牌橙保持统一 */
.scene-title,.scene-outro{--accent:var(--orange);--accent-soft:#ffe9d8;background:
  radial-gradient(780px 520px at 86% 22%, #e8f1fb 0%, rgba(255,255,255,0) 70%),
  radial-gradient(700px 480px at 8% 100%, #ffe7d4 0%, rgba(255,255,255,0) 72%),
  linear-gradient(180deg,#fbf7ef 0%,#f4ede1 100%)}
.scene-metrics,.scene-stat{--accent:var(--blue);--accent-soft:var(--blue-soft)}
.scene-timeline,.scene-steps{--accent:var(--teal);--accent-soft:var(--teal-soft)}
.scene-checklist{--accent:var(--teal);--accent-soft:var(--teal-soft)}
.scene-compare{--accent:var(--violet);--accent-soft:var(--violet-soft)}
.scene-factsheet{--accent:var(--amber);--accent-soft:var(--amber-soft)}
.scene-quote{--accent:var(--berry);--accent-soft:var(--berry-soft)}
.scene-summary{--accent:var(--teal);--accent-soft:var(--teal-soft)}

/* 报头 masthead：品牌 + 日期页码，底部中央留白给烧录字幕 */
.masthead{position:absolute;top:0;left:140px;right:140px;height:104px;display:flex;align-items:flex-end;justify-content:space-between;padding-bottom:22px;border-bottom:2px solid var(--ink);z-index:2}
.brand{display:flex;align-items:center;gap:20px;font-size:27px;font-weight:800;letter-spacing:7px}
.brand::before{content:'';width:16px;height:16px;background:var(--orange);border-radius:2px}
.mastmeta{font-size:26px;font-weight:500;letter-spacing:2px;color:var(--ink);font-variant-numeric:tabular-nums}
.mastmeta .page{color:var(--orange);font-weight:800}

.content{position:absolute;top:112px;left:140px;right:140px;bottom:168px;display:flex;flex-direction:column;justify-content:center;z-index:1}
.fit{width:100%}

/* 幽灵序号：使用当前场景强调色，保持低对比不抢内容 */
.ghost{position:absolute;top:86px;right:112px;font-size:280px;line-height:1;font-weight:900;letter-spacing:-12px;color:var(--accent);opacity:.11;z-index:0;user-select:none}

/* 文字层级：收紧默认字号，保证 5~6 条要点 + 结论在 808px 安全区内直接显示 */
.kicker{font-size:22px;letter-spacing:8px;color:var(--accent);font-weight:800;margin-bottom:14px}
h1{font-size:128px;line-height:1.08;font-weight:900;letter-spacing:-2px;text-wrap:balance}
h2{font-size:68px;line-height:1.12;font-weight:800;letter-spacing:-1px;text-wrap:balance}
h3{font-size:48px;line-height:1.2;font-weight:800}
h4{font-size:34px;line-height:1.32;font-weight:700}
.rule{width:104px;height:6px;background:var(--accent);margin:16px 0;border-radius:3px}
.hairline{height:1px;background:rgba(23,21,19,.14);margin:18px 0}
.sub{font-size:30px;line-height:1.45;color:var(--muted);letter-spacing:.3px;margin-bottom:14px}
.muted{color:var(--muted)}
.narration{font-size:38px;line-height:1.62;color:var(--ink);max-width:1460px;text-wrap:balance}
.narration.small{font-size:28px;line-height:1.55;color:var(--muted);max-width:1200px;text-wrap:balance}
.clamp{display:-webkit-box;-webkit-line-clamp:5;-webkit-box-orient:vertical;overflow:hidden}

/* 编号行：场景强调色粗体序号 + 细分隔线，统一无衬线 */
.rows{border-top:2px solid rgba(23,21,19,.85)}
.row{display:flex;align-items:baseline;gap:24px;padding:14px 0;border-bottom:1px solid rgba(23,21,19,.12)}
.rownum{font-size:27px;line-height:1.45;font-weight:800;color:var(--accent);flex:0 0 auto;min-width:52px;white-space:nowrap;letter-spacing:.3px;font-variant-numeric:tabular-nums}
.rowtext{font-size:33px;line-height:1.42;font-weight:600}
.rowtext b,.rowtext strong{font-weight:800}
.rows.compact .row{padding:9px 0}
.rows.compact .rownum{font-size:25px;line-height:1.5;min-width:44px}
.rows.compact .rowtext{font-size:30px;line-height:1.42}
.rows.two-col{columns:2;column-gap:64px;border-top:0}
.rows.two-col .row{break-inside:avoid;padding:12px 0;border-top:1px solid rgba(23,21,19,.12);border-bottom:0}

/* 拉引：场景强调色左竖线 + 粗体大字 */
.pull{border-left:8px solid var(--accent);padding:4px 0 4px 28px;margin-top:12px;font-size:38px;line-height:1.45;font-weight:700;max-width:1500px;text-wrap:balance}

.center{display:flex;flex-direction:column;align-items:center;text-align:center}
.center h1{font-size:132px}
.center .rule{margin:34px auto}
.center .kicker{margin-bottom:26px}
.center .narration{max-width:1380px}

/* 大数字版式：适度放大但不挤压周围内容 */
.statnum{font-size:164px;line-height:.92;font-weight:900;letter-spacing:-4px;color:var(--accent);font-variant-numeric:tabular-nums}
.statnum.long{font-size:130px;letter-spacing:-3px}
.statnum.xlong{font-size:104px;letter-spacing:-2px}
.statlabel{font-size:30px;line-height:1.42;font-weight:600;margin-top:14px}

/* 大数字双栏版式（模板 stat）：左核心数字，右支撑要点 */
.statwrap{display:flex;gap:64px;align-items:center}
.statwrap.single{display:block}
.statmain{flex:1.05;min-width:0}
.statkicker{font-size:22px;letter-spacing:8px;color:var(--accent);font-weight:800;margin-bottom:14px}
.statsub{font-size:30px;line-height:1.45;color:var(--muted);margin-bottom:12px;max-width:920px}
.statside{flex:1;min-width:0;border-left:1px solid rgba(23,21,19,.14);padding-left:48px;display:flex;flex-direction:column;gap:20px}
.statdetail{display:flex;gap:18px;align-items:flex-start}
.statidx{font-size:24px;line-height:1.55;font-weight:800;color:var(--accent);flex:0 0 38px;font-variant-numeric:tabular-nums}
.stattext{font-size:29px;line-height:1.45;font-weight:500;color:#2b2722}

/* 引言版式：场景强调色竖线 + 粗体无斜体引文 */
.quotewrap{display:flex;gap:64px;align-items:center}
.quotewrap.single{display:block}
.quotemain{flex:1.12;min-width:0}
.quotetext{border-left:8px solid var(--accent);padding:6px 0 6px 34px;font-size:48px;line-height:1.42;font-weight:800;max-width:1400px;text-wrap:balance}
.quoteattr{margin-top:22px;padding-left:42px;font-size:28px;line-height:1.5;color:var(--muted);font-weight:500;letter-spacing:1px}
.quoteside{flex:1;min-width:0;border-left:1px solid rgba(23,21,19,.14);padding-left:48px;display:flex;flex-direction:column;gap:20px}
.quotesidetitle{font-size:21px;letter-spacing:7px;color:var(--accent);font-weight:800;margin-bottom:2px}
.quotedetail{display:flex;gap:18px;align-items:flex-start}

/* 对比版式：左右两栏双色卡片 + 中央紫色 VS 圆标 */
.compare{display:flex;gap:40px;align-items:stretch;--left:var(--blue);--left-soft:var(--blue-soft);--right:var(--berry);--right-soft:var(--berry-soft)}
.compare .col{flex:1;background:linear-gradient(180deg,var(--col-soft,var(--accent-soft)) 0%,var(--paper-2) 64%);border:1px solid rgba(23,21,19,.08);border-top:5px solid var(--col-accent,var(--accent));border-radius:0 0 16px 16px;padding:24px 32px 30px;box-shadow:0 10px 28px rgba(23,21,19,.04)}
.compare .col:first-child{--col-accent:var(--left);--col-soft:var(--left-soft)}
.compare .col:last-child{--col-accent:var(--right);--col-soft:var(--right-soft)}
.compare .coltitle{font-size:38px;line-height:1.3;font-weight:800;margin-bottom:12px;color:var(--col-accent,var(--ink))}
.compare .coltext{font-size:31px;line-height:1.55;color:#3f3a33}
.compare .col .accent{color:var(--col-accent,var(--accent))}
.compare .vs{align-self:center;flex:0 0 92px;width:92px;height:92px;border-radius:50%;background:linear-gradient(135deg,var(--violet) 0%,#7b63d8 100%);color:#fff;font-size:46px;font-weight:900;letter-spacing:-1px;display:flex;align-items:center;justify-content:center;box-shadow:0 10px 22px rgba(89,73,184,.28)}

/* 时间线版式：场景强调色圆点 + 粗体时间 + 事件 */
.timeline{display:flex;flex-direction:column}
.tlrow{display:flex;gap:24px;align-items:center;padding:14px 0;border-bottom:1px solid rgba(23,21,19,.12)}
.tlrow:first-child{border-top:2px solid rgba(23,21,19,.85)}
.stage .tlrow::before{content:'';width:14px;height:14px;background:var(--accent);border-radius:50%;flex:0 0 14px}
.tltime{font-size:28px;line-height:1.4;font-weight:800;color:var(--accent);flex:0 0 220px;font-variant-numeric:tabular-nums}
.tltext{font-size:31px;line-height:1.42;font-weight:600}

/* 双栏编号卡片（article / flash）：按序轮换四种编辑色 */
.briefgrid{display:grid;grid-template-columns:1fr 1fr;gap:16px 20px}
.briefgrid.dense{gap:12px 16px}
.briefcard{display:flex;gap:16px;align-items:flex-start;background:linear-gradient(160deg,var(--card-soft,var(--accent-soft)) 0%,var(--paper-2) 58%);border:1px solid rgba(23,21,19,.07);border-left:5px solid var(--card-accent,var(--accent));border-radius:12px;padding:16px 22px;box-shadow:0 6px 18px rgba(23,21,19,.03)}
.briefcard:nth-child(4n+1){--card-accent:var(--orange);--card-soft:#fff1e5}
.briefcard:nth-child(4n+2){--card-accent:var(--blue);--card-soft:var(--blue-soft)}
.briefcard:nth-child(4n+3){--card-accent:var(--teal);--card-soft:var(--teal-soft)}
.briefcard:nth-child(4n+4){--card-accent:var(--amber);--card-soft:var(--amber-soft)}
.briefnum{font-size:22px;line-height:1.6;font-weight:800;color:var(--card-accent,var(--accent));flex:0 0 38px;font-variant-numeric:tabular-nums}
.brieftext{font-size:29px;line-height:1.45;font-weight:600}
.briefgrid.dense .briefcard{padding:11px 18px}
.briefgrid.dense .briefnum{font-size:20px;line-height:1.65;flex-basis:32px}
.briefgrid.dense .brieftext{font-size:26px;line-height:1.42}

/* 便当格卡片版式：3 列卡片，多色轮换，featured 首卡黑底放大 */
.bentogrid{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}
.bentogrid.dense{gap:12px}
.bentocard{display:flex;flex-direction:column;gap:8px;background:linear-gradient(155deg,var(--card-soft,var(--accent-soft)) 0%,var(--paper-2) 62%);border:1px solid rgba(23,21,19,.07);border-left:5px solid var(--card-accent,var(--accent));border-radius:14px;padding:20px 24px;min-height:132px;box-shadow:0 8px 20px rgba(23,21,19,.03)}
.bentogrid > .bentocard:nth-child(6n+1){--card-accent:var(--orange);--card-soft:#fff1e5}
.bentogrid > .bentocard:nth-child(6n+2){--card-accent:var(--blue);--card-soft:var(--blue-soft)}
.bentogrid > .bentocard:nth-child(6n+3){--card-accent:var(--teal);--card-soft:var(--teal-soft)}
.bentogrid > .bentocard:nth-child(6n+4){--card-accent:var(--amber);--card-soft:var(--amber-soft)}
.bentogrid > .bentocard:nth-child(6n+5){--card-accent:var(--berry);--card-soft:var(--berry-soft)}
.bentogrid > .bentocard:nth-child(6n+6){--card-accent:var(--violet);--card-soft:var(--violet-soft)}
.bentocard.featured{grid-column:span 2;--card-accent:#ff9a52;--card-soft:#2b2620;background:#171513;border-color:#171513;border-left-color:#ff8a3d}
.bentokicker{font-size:21px;line-height:1.35;font-weight:800;color:var(--card-accent,var(--accent));letter-spacing:1.5px}
.bentocard.featured .bentokicker{color:#ff9a52}
.bentotext{font-size:28px;line-height:1.42;font-weight:600}
.bentocard.featured .bentotext{color:#fbf7ef;font-size:31px}
.bentogrid.dense .bentocard{padding:15px 20px;min-height:112px}
.bentogrid.dense .bentotext{font-size:25px;line-height:1.4}

/* 指标卡版式：顶部彩色边 + 大数字，四张卡轮换蓝 / 青 / 琥珀 / 橙 */
.metricgrid{display:grid;grid-template-columns:repeat(4,1fr);gap:16px}
.metricgrid.cols3{grid-template-columns:repeat(3,1fr)}
.metriccard{display:flex;flex-direction:column;gap:8px;background:linear-gradient(180deg,var(--card-soft,var(--accent-soft)) 0%,var(--paper-2) 68%);border:1px solid rgba(23,21,19,.07);border-top:5px solid var(--card-accent,var(--accent));border-radius:14px;padding:22px 24px 24px;box-shadow:0 8px 20px rgba(23,21,19,.03)}
.metricgrid > .metriccard:nth-child(4n+1){--card-accent:var(--blue);--card-soft:var(--blue-soft)}
.metricgrid > .metriccard:nth-child(4n+2){--card-accent:var(--teal);--card-soft:var(--teal-soft)}
.metricgrid > .metriccard:nth-child(4n+3){--card-accent:var(--amber);--card-soft:var(--amber-soft)}
.metricgrid > .metriccard:nth-child(4n+4){--card-accent:var(--orange);--card-soft:var(--orange-soft)}
.metricvalue{font-size:60px;line-height:1.1;font-weight:900;letter-spacing:-1px;color:var(--card-accent,var(--accent));font-variant-numeric:tabular-nums;word-break:break-word}
.metricgrid.cols3 .metricvalue{font-size:74px}
.metriclabel{font-size:28px;line-height:1.32;font-weight:800}
.metricdesc{font-size:26px;line-height:1.42;color:var(--muted);margin-top:2px}

/* 字段表版式：斑马纹暖色行 + 橙色字段名 */
.facttable{display:flex;flex-direction:column;gap:2px}
.factrow{display:flex;gap:28px;align-items:flex-start;padding:11px 16px;border-bottom:1px solid rgba(23,21,19,.08);border-radius:10px}
.factrow:nth-child(odd){background:var(--accent-soft)}
.factkey{flex:0 0 196px;font-size:27px;line-height:1.45;font-weight:800;color:var(--accent)}
.factval{flex:1;min-width:0;font-size:29px;line-height:1.45;font-weight:600}
.facttable.dense .factrow{padding:8px 14px}
.facttable.dense .factkey{flex-basis:164px;font-size:24px}
.facttable.dense .factval{font-size:26px}

/* 清单版式：场景强调色对勾 + 标题说明卡片 */
.checkgrid{display:grid;grid-template-columns:1fr 1fr;gap:16px 20px}
.checkcard{display:flex;gap:18px;align-items:flex-start;background:linear-gradient(160deg,var(--accent-soft) 0%,var(--paper-2) 62%);border:1px solid rgba(23,21,19,.07);border-radius:14px;padding:20px 24px}
.checkcard.wide{grid-column:1 / -1}
.checkmark{flex:0 0 42px;width:42px;height:42px;border-radius:50%;background:var(--accent);color:#fff;font-size:24px;font-weight:900;line-height:1;display:flex;align-items:center;justify-content:center}
.checkbody{flex:1;min-width:0}
.checktitle{font-size:29px;line-height:1.35;font-weight:800}
.checkdesc{font-size:26px;line-height:1.45;color:var(--muted);margin-top:4px}

/* 趋势总结版式：标题 + 核心判断条 + 多色支撑信号卡片 */
.sumhead{display:flex;flex-direction:column;align-items:flex-start;gap:10px;margin-bottom:18px}
.sumhead .kicker{margin-bottom:0}
.sumhead h2{margin:0}
.sumlead{border-left:8px solid var(--accent);background:var(--accent-soft);border-radius:0 12px 12px 0;padding:16px 26px;font-size:34px;line-height:1.42;font-weight:800;margin-bottom:16px;text-wrap:balance}
.sumgrid{display:grid;grid-template-columns:1fr 1fr;gap:12px 18px}
.sumgrid.dense{gap:10px 14px}
.sumcard{display:flex;gap:14px;align-items:flex-start;background:linear-gradient(160deg,var(--card-soft,var(--accent-soft)) 0%,var(--paper-2) 62%);border:1px solid rgba(23,21,19,.07);border-left:5px solid var(--card-accent,var(--accent));border-radius:12px;padding:13px 18px}
.sumgrid > .sumcard:nth-child(4n+1){--card-accent:var(--orange);--card-soft:#fff1e5}
.sumgrid > .sumcard:nth-child(4n+2){--card-accent:var(--blue);--card-soft:var(--blue-soft)}
.sumgrid > .sumcard:nth-child(4n+3){--card-accent:var(--teal);--card-soft:var(--teal-soft)}
.sumgrid > .sumcard:nth-child(4n+4){--card-accent:var(--amber);--card-soft:var(--amber-soft)}
.sumidx{flex:0 0 36px;font-size:22px;line-height:1.55;font-weight:800;color:var(--card-accent,var(--accent));font-variant-numeric:tabular-nums}
.sumtext{font-size:27px;line-height:1.42;font-weight:600}
.sumgrid.dense .sumcard{padding:10px 16px}
.sumgrid.dense .sumtext{font-size:25px}

/* 章节进度条：底部分段条 + 章节简写，位于字幕净空区之下 */
.chapters{position:absolute;left:140px;right:140px;bottom:10px;z-index:3}
.chbar{display:flex;gap:5px;height:7px;margin-bottom:8px}
.chseg{position:relative;background:#e2d9ca;border-radius:3px;overflow:hidden;flex:1}
.chseg.done{background:rgba(23,21,19,.55)}
.chfill{position:absolute;left:0;top:0;bottom:0;background:var(--orange)}
.chlabels{display:flex;gap:5px}
.chlabel{flex:1;text-align:center;font-size:19px;font-weight:700;letter-spacing:5px;text-indent:5px;color:#a79f92}
.chlabel.done{color:var(--ink)}
.chlabel.active{color:var(--orange)}

/* AI 页面生成可用的强调工具：主题强调色、弱化灰、行内相对数字、描边徽章 */
.accent{color:var(--accent);font-weight:800}
.dim{color:#7a7368}
.huge{font-size:1.28em;line-height:1;font-weight:900;letter-spacing:-.5px;color:var(--accent);font-variant-numeric:tabular-nums;margin-right:4px}
.tag{display:inline-block;border:2px solid var(--accent);background:var(--accent-soft);color:var(--accent);font-size:23px;font-weight:800;letter-spacing:3px;padding:6px 18px;border-radius:999px}
.serif{font-family:inherit;font-style:normal;font-weight:800}

/* 极端超长页面的渐进压缩：优先收紧间距与次级字号，尽量保持正文 ≥26px，不直接整页大幅缩小 */
.fit.fit-compact h2{font-size:56px!important;line-height:1.12!important;margin-top:4px!important}
.fit.fit-compact .kicker{margin-bottom:8px!important}
.fit.fit-compact .rule{margin:10px 0!important}
.fit.fit-compact .hairline{margin:11px 0!important}
.fit.fit-compact .sub{font-size:27px!important;line-height:1.4!important}
.fit.fit-compact .row{padding:8px 0!important}
.fit.fit-compact .rowtext{font-size:28px!important;line-height:1.4!important}
.fit.fit-compact .rows.compact .rowtext{font-size:26px!important}
.fit.fit-compact .rows.compact .row{padding:6px 0!important}
.fit.fit-compact .statnum{font-size:128px!important}
.fit.fit-compact .statnum.long{font-size:108px!important}
.fit.fit-compact .statnum.xlong{font-size:88px!important}
.fit.fit-compact .statlabel{font-size:26px!important;margin-top:10px!important}
.fit.fit-compact .pull{font-size:31px!important}
.fit.fit-compact .huge{font-size:1.18em!important}
.fit.fit-compact .tlrow{padding:9px 0!important}
.fit.fit-compact .tltext{font-size:27px!important}
.fit.fit-compact .tltime{font-size:25px!important;flex-basis:172px!important}
.fit.fit-compact .briefcard,.fit.fit-compact .bentocard{padding:13px 18px!important}
.fit.fit-compact .brieftext,.fit.fit-compact .bentotext{font-size:26px!important}
.fit.fit-compact .bentocard.featured .bentotext{font-size:28px!important}
.fit.fit-compact .metriccard{padding:17px 18px 19px!important}
.fit.fit-compact .metricvalue{font-size:48px!important}
.fit.fit-compact .metriclabel{font-size:24px!important}
.fit.fit-compact .metricdesc{font-size:22px!important}
.fit.fit-compact .factrow{padding:7px 14px!important}
.fit.fit-compact .factkey{font-size:23px!important;flex-basis:152px!important}
.fit.fit-compact .factval{font-size:25px!important}
.fit.fit-compact .sumlead{font-size:30px!important;padding:13px 22px!important;margin-bottom:12px!important}
.fit.fit-compact .sumcard{padding:10px 15px!important}
.fit.fit-compact .sumtext{font-size:25px!important}
`;
