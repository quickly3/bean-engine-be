/**
 * hn-newsprint 主题样式表：HackerNews 报纸印刷风。
 * 唯一强调色 HN 橙，衬线数字 + 无衬线正文，底部留字幕净空。
 */
export const THEME_CSS = `
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:1920px;height:1080px;overflow:hidden}
body{font-family:'Microsoft YaHei','PingFang SC','Noto Sans SC','Segoe UI',sans-serif;color:#141414;background:#f7f4ef}
.serif{font-family:'Times New Roman',Georgia,serif}

/* 报头 masthead：所有页脚信息上移至此，底部中央留白给烧录字幕 */
.masthead{position:absolute;top:0;left:140px;right:140px;height:104px;display:flex;align-items:flex-end;justify-content:space-between;padding-bottom:22px;border-bottom:2px solid #141414;z-index:2}
.brand{display:flex;align-items:center;gap:20px;font-size:27px;font-weight:800;letter-spacing:7px}
.brand::before{content:'';width:16px;height:16px;background:#FF6600}
.mastmeta{font-family:'Times New Roman',Georgia,serif;font-size:27px;letter-spacing:2px;color:#141414}
.mastmeta .page{color:#FF6600;font-weight:700}

.content{position:absolute;top:104px;left:140px;right:140px;bottom:168px;display:flex;flex-direction:column;justify-content:center;z-index:1}
.fit{width:100%}

/* 幽灵序号：超大衬线数字，杂志页码感 */
.ghost{position:absolute;top:96px;right:120px;font-family:'Times New Roman',Georgia,serif;font-style:italic;font-size:300px;line-height:1;color:#e7e1d6;z-index:0;user-select:none}

.kicker{font-size:26px;letter-spacing:14px;color:#FF6600;font-weight:800;margin-bottom:40px}
h1{font-size:150px;line-height:1.08;font-weight:800;letter-spacing:2px}
h2{font-size:88px;line-height:1.12;font-weight:800}
.rule{width:130px;height:6px;background:#FF6600;margin:46px 0}
.hairline{height:1px;background:rgba(20,20,20,.85);margin:40px 0 48px}
.sub{font-size:38px;color:#141414;letter-spacing:1px}
.muted{color:#57534b}
.narration{font-size:42px;line-height:1.68;color:#141414;max-width:1460px}
.narration.small{font-size:32px;color:#57534b;max-width:1200px;text-wrap:balance}
.clamp{display:-webkit-box;-webkit-line-clamp:5;-webkit-box-orient:vertical;overflow:hidden}

/* 编号行：衬线大数字 + hairline 分隔，取代圆点徽章 */
.rows{border-top:1px solid rgba(20,20,20,.85)}
.row{display:flex;align-items:baseline;gap:46px;padding:32px 0;border-bottom:1px solid rgba(20,20,20,.25)}
.rownum{font-family:'Times New Roman',Georgia,serif;font-style:italic;font-size:58px;line-height:1;color:#FF6600;flex:0 0 96px}
.rowtext{font-size:38px;line-height:1.42;font-weight:600}
.rows.compact .row{padding:22px 0}
.rows.compact .rowtext{font-size:32px}

/* 拉引：橙色左竖线 + 大字 */
.pull{border-left:10px solid #FF6600;padding-left:52px;font-size:50px;line-height:1.6;font-weight:600;max-width:1500px}

.center{align-items:center;text-align:center}
.center h1{font-size:120px}
.center .rule{margin:46px auto}

/* 大数字版式：巨大衬线数字 + 含义说明 */
.statnum{font-family:'Times New Roman',Georgia,serif;font-style:italic;font-size:320px;line-height:.95;color:#FF6600}
.statlabel{font-size:46px;line-height:1.45;font-weight:600;margin-top:34px}

/* 引言版式：橙色竖线 + 斜体衬线引文 */
.quotetext{border-left:10px solid #FF6600;padding-left:52px;font-family:'Times New Roman',Georgia,serif;font-style:italic;font-size:60px;line-height:1.5;font-weight:700;max-width:1500px}
.quoteattr{margin-top:38px;font-size:32px;color:#57534b;letter-spacing:1px}

/* 对比版式：左右两栏 + 中央 VS */
.compare{display:flex;gap:56px;align-items:stretch}
.compare .col{flex:1;border-top:2px solid #141414;padding-top:30px}
.compare .coltitle{font-size:46px;font-weight:800;margin-bottom:18px}
.compare .coltext{font-size:32px;line-height:1.5;color:#57534b}
.compare .vs{align-self:center;font-family:'Times New Roman',Georgia,serif;font-style:italic;font-size:72px;font-weight:700;color:#FF6600}

/* 时间线版式：橙色圆点 + 衬线时间 + 事件 */
.tlrow{display:flex;gap:44px;align-items:baseline;padding:30px 0;border-bottom:1px solid rgba(20,20,20,.25)}
.tlrow:first-child{border-top:1px solid rgba(20,20,20,.85)}
.tltime{font-family:'Times New Roman',Georgia,serif;font-style:italic;font-size:42px;line-height:1;color:#FF6600;flex:0 0 300px}
.tltext{font-size:36px;line-height:1.45;font-weight:600}
.tlrow::before{content:'';width:14px;height:14px;background:#FF6600;border-radius:50%;flex:0 0 14px;align-self:center}

/* 章节进度条：底部分段条 + 章节简写，字幕净空区之上留白，条带压在最底边 */
.chapters{position:absolute;left:140px;right:140px;bottom:10px;z-index:3}
.chbar{display:flex;gap:5px;height:7px;margin-bottom:8px}
.chseg{position:relative;background:#e7e1d6;border-radius:2px;overflow:hidden;flex:1}
.chseg.done{background:rgba(20,20,20,.55)}
.chfill{position:absolute;left:0;top:0;bottom:0;background:#FF6600}
.chlabels{display:flex;gap:5px}
.chlabel{flex:1;text-align:center;font-size:19px;font-weight:700;letter-spacing:5px;text-indent:5px;color:#b8b0a1}
.chlabel.done{color:#141414}
.chlabel.active{color:#FF6600}

/* AI 页面生成可用的强调工具：橙色强调、弱化灰、行内大数字、描边徽章 */
.accent{color:#FF6600}
.dim{color:#57534b}
.huge{font-family:'Times New Roman',Georgia,serif;font-style:italic;font-size:120px;line-height:1.15;color:#FF6600}
.tag{display:inline-block;border:2px solid #FF6600;color:#FF6600;font-size:26px;font-weight:700;letter-spacing:4px;padding:8px 24px;border-radius:999px}
`;
