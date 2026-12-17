# AI 日报画面「杂志编辑风」改版计划

## Context

`renderScenes`（P4 画面截图）当前由 [scene.template.ts](file:///d:/www/bean-engine-be/src/service/video/templates/scene.template.ts) 产出纯深蓝渐变底 + 裸文字排版，实拍帧（output/videos/2026-12-01/frames）问题明显：视觉层级单薄、留白失衡、无新闻卡片要素、左下 accent 色条意义不明。

用户选定方向：**杂志编辑风**（超大标题、强黑白对比、单一强调色、大量留白），**仅优化视觉层**，不改剧本生成数据链路（不扩展 tag/source 字段）。

参考来源：
- LobeHub [ai-news-poster skill](https://lobehub.com/skills/openclaw-skills-ai-news-poster)：序号徽章、三层文字层级（主标题占 60-70% 视觉）、单强调色、克制装饰
- 新闻横幅设计三层信息层级原则：primary / secondary / tertiary，多余层级一律砍掉

## 设计语言（杂志编辑风）

- **底色**：纸感暖白 `#F7F4EF`；**正文近黑** `#141414`；**唯一强调色** HN 橙 `#FF6600`（呼应 Hacknews 品牌），替换现有 ACCENT_BY_TYPE 六色映射
- **报头 masthead**：顶部细通栏 —— 左侧品牌名（加粗黑体 + 字距）、右侧 `日期 · 05/12` 页码，下方 1px 黑色 hairline
- **巨型标题**：title 场景 h1 ≥150px；内页 h2 ~90px，行高 1.05，字重 800
- **幽灵序号**：场景右上放超大衬线数字（Times New Roman，浅灰 `#E5E0D8`，约 280px），杂志页码感，不干扰主文案
- **bullets / list**：去掉圆点/圆形徽章，改为大号衬线数字编号（强调色）+ 条目间 hairline 分隔；主文案层级最大
- **article**：巨型 heading + hairline + narration 大字号排版
- **summary**：kicker（橙色小字加宽字距）+ 大字拉引式正文
- **outro / cover**：报头式顶部 + 居中超大标题 + 底部细线上方数据来源行
- **底部中央保持净空**（字幕烧录区），页脚信息全部上移到报头，避免字幕压字

## 改动文件

1. **`src/service/video/templates/scene.template.ts`** — 重写 `BASE_STYLE`、`renderSceneHtml`、`renderCoverHtml`、`renderBody`；`renderSceneHtml` 签名增加可选参数 `sceneIndex` / `sceneTotal`（缺省时页码区显示日期即可），保持向后兼容
2. **`src/service/video/videoFrame.service.ts`** — `renderScenePage` 接收并传入场景序号/总数（调用处已有 `index` 与 `total`，透传即可）；渲染管线（并发、无头、字体等待）不动
3. **`src/service/video/videoCompose.service.ts:15-16`** — `SUBTITLE_STYLE` 的 `PrimaryColour` 由白色改为深色 `&H00141414`、去掉描边（`Outline=0`），适配浅色纸底；字幕位置/字号不动

## 兼容性

- `script.json` 结构不变，旧剧本可直接复用；`VideoScene` 类型不变
- 不引入新依赖、不下载网络字体，仅用系统字体栈（Microsoft YaHei / Times New Roman）
- `renderCoverHtml` 同步改版，保持风格一致

## 验证

1. `npm run cli -- video:daily -c frames --date 2026-12-01` —— 复用已有 script.json 重截全部帧到 `output/videos/2026-12-01/frames`
2. Read 抽查各类型帧：s01（title）、s05（article）及 bullets / list / summary / outro 各一 —— 检查层级、留白、幽灵序号、报头页码
3. `npm run cli -- video:daily -c cover --date 2026-12-01` —— 检查封面风格一致
4. `npm run cli -- video:daily -c compose --date 2026-12-01` —— 合成后抽查视频帧，确认深色字幕在浅底上可读、不与报头重叠
