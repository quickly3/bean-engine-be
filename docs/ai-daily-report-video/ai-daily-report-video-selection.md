# AI 日报视频 · 交互选题流程设计（`video-selection`）

> 本文档描述「视频日报交互选题」新流程的设计与实现约定：先由 AI 结合中文摘要对昨日候选新闻做吸引力打分，再由人工在前端交互终选，最终 `video:daily` 流水线优先消费人工终选名单。
> 与 `ai-daily-report-video-pipeline.md`（流水线唯一权威需求文档）的关系：本文档定义选题阶段的上下游交互；P1.5 行为变更（优先读取人工终选）需两份文档同步更新。

## 1. 背景与问题

早期 `video:daily` 流程中，P1.5 选材过滤依赖一次性的 LLM 现场判断（已移除的 `VIDEO_NEWS_FILTER_PROMPT`）：

- LLM 只依据 title + summary 一次性返回 id 数组，结果不持久化；
- 没有人工参与环节，选题质量完全依赖模型单次判断；
- 「观众吸引力」没有显式、可复查的评分标准。

新流程目标：**AI 结合中文摘要逐条打吸引力分并给出理由 → 人工在前端查看分析、交互终选 → 流水线优先使用人工终选名单；无终选名单时按 P0 维度总分 totalScore 自动筛选，不再调用 LLM**。

## 2. 整体流程

```
阶段 1  后端 AI 分析
  昨日候选新闻（HackNews：summary_cn 非空、category = AI_APPLICATION、createdAt 在昨日整天）
    → AI 应用类新闻在摘要阶段合并打分：摘要队列生成 summary_cn 的同一次 LLM 调用中
      顺带输出六维评分 + 推荐理由 + 一句话钩子（SUMMARIZE_CONTENT_WITH_SELECTION_PROMPT），
      基于标题 + 正文全文打分，成功后 create-only 写入 hack_news_video_analysis
    → 摘要早于该功能上线、或合并打分缺失/解析失败的条目由批量打分兜底补齐
      （未分析或缺少 dimensions 的条目批量调用 LLM 打分；已有完整 dimensions 跳过；同日并发任务复用）

阶段 2  前端交互终选
  hacker-news 页面新板块「视频日报选题」
    → 日期选择（默认昨天）+ 候选列表按总分排序
    → 每条展示：中文标题、总分、六维分、推荐理由、钩子、可展开的中文摘要
    → 人工勾选终选（上限 15 条，与 MAX_SELECTED_NEWS 一致）→ POST 保存

阶段 3  视频流水线对接
  P0 dimensions：按视频日期前一天补全候选新闻缺失的 dimensions（已有完整维度跳过，不重复生成）
  P1.5 filterByTotalScore 优先读取当天 selected = true 的名单：
    - 有终选名单 → 直接使用，跳过维度分自动筛选
    - 无终选名单 → 按 P0 维度总分 totalScore 自动筛选（≥ 70 分、降序、上限 15 条，纯数据库查询不调 LLM）
```

## 3. 数据模型（新增）

Prisma 新表（`prisma/schema.prisma`）：

```prisma
model HackNewsVideoAnalysis {
  id          Int      @id @default(autoincrement())
  hackNewsId  Int
  reportDate  DateTime @db.Date   // 选题对应的日报日期（昨天）
  totalScore  Int                 // 吸引力总分 0~100
  dimensions  Json                // 六维分项得分
  reason      String              // AI 推荐理由
  hook        String              // 一句话开场钩子（可用于视频引导语）
  selected    Boolean  @default(false) // 人工终选标记
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt
  hackNews    HackNews @relation(fields: [hackNewsId], references: [id])

  @@unique([hackNewsId, reportDate])
  @@map("hack_news_video_analysis")
}
```

`dimensions` JSON 结构：

```json
{
  "impact": 0,          // 冲击力：爆款潜力、刷屏级事件（权重 25%）
  "novelty": 0,         // 新奇度：首发、突破、第一次能跑起来（权重 15%）
  "handsOn": 0,         // 上手价值：有 demo/开源仓库/免费额度，看完就能试（权重 20%）
  "buzz": 0,            // 话题性：讨论、转发、争议度（权重 10%）
  "story": 0,           // 故事性：情绪价值、翻车名场面、反直觉发现（权重 10%）
  "chinaRelevance": 0   // 中国相关度：与中国读者/中国科技圈的相关程度（权重 20%）
}
```

各维度 0~100。评分画像对齐早期 LLM 现场筛选（已移除的 `VIDEO_NEWS_FILTER_PROMPT`）的观众定义：18~35 岁、关注 AI 与科技圈、喜欢动手尝鲜的开发者和极客；日报观众以中文用户为主，`chinaRelevance` 衡量内容对中国读者的相关程度。

## 4. 后端服务与 API

### 4.1 服务

新增 `src/service/hacknews/hackNewsVideoSelection.service.ts`：

- `analyzeCandidates(date)`：按 P1 取数条件（复用 `fetchSourceRaw` 的查询口径）取出候选；只对**缺少分析记录或 dimensions 缺失/不完整**的候选分批（每批 10 条）调用 `DeepSeekService.chatWithSystem`（`flash`、thinking 关闭，带 `label` 计入 token 统计）打分；已有完整六维 dimensions 的条目直接跳过。同一天已有任务在执行时复用同一个 Promise，避免并发重复调用。已有分析记录但缺 dimensions 时只补 `dimensions`，不覆盖原 `totalScore`/`reason`/`hook`/`selected`；无分析记录时创建完整记录。返回 `{ date, total, skipped, analyzedNow, failed }`，解析失败或未返回有效 dimensions 的条目计入 `failed`，下次可重试，不阻塞整批。
- `listCandidates(date)`：联查 HackNews + 分析结果，按 `totalScore desc` 返回（未分析的排最后，按 HN score 倒序）；如存在未分析或缺少有效 dimensions 的条目则后台 fire-and-forget 触发 `analyzeCandidates`（进行中任务 Map 防同日并发），接口立即返回 `analyzing: true`，前端轮询刷新。
- `getReportDateForVideoDate(videoDate)`：将视频日期换算为候选新闻/打分的 `reportDate`（视频日期前一天，缺省视频日期为当天即昨天）。
- `saveSelection(date, hackNewsIds)`：将该日期下所有记录 `selected` 置 false，再把我传入的 ids 置 true；ids 数量 > 15 时截断到 15（与 `MAX_SELECTED_NEWS` 一致）。

### 4.2 提示词

新增 `src/prompts/video-selection-score.prompt.ts`：

- 输入：批量新闻（id、title_cn、summary_cn），JSON 输出每条的 `{ id, totalScore, dimensions, reason, hook }`；
- 要求：只依据 title_cn 与 summary_cn 判断，不臆测；纯讨论帖/论文/小版本迭代直接给低分；hook 为可直接用于视频开场引导的一句话（≤ 30 字）。

### 4.3 Controller

新增 `src/controller/hacknews-video-selection.controller.ts`（挂载在 `hacknews` 路由下）：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/hacknews/video-selection?date=YYYY-MM-DD` | 返回候选列表（含分析结果，按总分排序）；date 缺省为昨天；对未分析或缺少有效 dimensions 的条目后台异步打分，返回 `analyzing: true` 供前端轮询 |
| POST | `/hacknews/video-selection` | body: `{ date, ids: number[] }`，保存人工终选名单（超过 15 条截断） |

实现细节：`reportDate` 为 Prisma `@db.Date`，读写统一使用 `YYYY-MM-DD T00:00:00.000Z`（UTC 零点）口径。

## 5. 前端交互页面

位置：`bean-engine-fe` 独立页面 `src/app/pages/video-selection/`（路由 `/video-selection`，导航菜单「视频日报选题」）：

- 日期选择器，默认昨天；页面打开即加载数据，分析进行中每 5 秒轮询刷新；
- 候选列表按 AI 总分排序，每条含：中文标题、总分、六维分（标签形式）、推荐理由、钩子；中文摘要默认折叠、可展开；
- 勾选终选，上限 15 条，实时显示已选计数；
- 「保存终选」按钮调用 POST 接口；保存成功后提示可运行 `npm run cli -- video:daily --date <date>` 生成视频；
- API 走前端现有 `environment.apiURL`。

## 6. 流水线对接（P0 dimensions + P1.5 行为变更）

1. **P0 维度打分（dimensions）**：`video:daily` 默认全流程第一步调用 `HackNewsVideoSelectionService.analyzeCandidates(reportDate)`，其中 `reportDate = 视频日期 - 1 天`，为候选新闻补齐缺失的 dimensions；已有完整 dimensions 的条目跳过，不重复生成，也不覆盖已有人工终选。由于 AI 应用类新闻的摘要阶段已合并打分，本阶段通常只作为兜底，处理摘要早于合并功能上线或合并打分解析失败的条目。该阶段失败条目只记录日志并留待下次补齐，不阻塞后续视频生成。
   - 合并打分容错：模型输出的 JSON 先尝试直接解析，失败后做字符串内裸控制字符/尾逗号修复再解析；仍失败时按字段抢救出 `summary_cn` 与 `selection` 子对象，摘要照常落库、打分缺失部分由 P0 兜底。
2. 也可单独执行 CLI 补齐：`yarn cli video:daily -c dimensions --date 2026-12-27`（`--date` 沿用视频日期口径，实际处理候选日期 2026-12-26；缺省为当天 → 昨天）。
3. **P1.5 筛选**：`videoScript.service.ts` 的 `filterByTotalScore` 逻辑：
   - 查询 `hack_news_video_analysis` 中 `reportDate = 昨日 && selected = true` 的记录；
   - 存在且 ≥ 3 条 → 直接作为筛选结果（跳过自动筛选，P1.5 完成）；
   - 不存在或 < 3 条 → 查询同表昨日全部记录的 `totalScore`，保留 ≥ 70 分（`MIN_TOTAL_SCORE = 70`）的条目并按总分降序、上限 15 条（纯数据库查询，不调用 LLM）；数据库查询失败取前 15 条全量，筛选结果 < 3 条回退全量。

同步要求：修改行为时按 `ai-daily-report-video-pipeline.md` 的文档维护规则，两份文档同一次提交内更新。

## 7. 验收要点

- 同一日期重复 GET 或重复执行 dimensions CLI 不重复打分（已有完整 dimensions 的条目全部跳过）；
- 缺少分析记录或 dimensions 为空/不完整的候选会被生成补齐，且不覆盖已有总分/理由/钩子/终选状态；
- 同日并发触发打分复用同一任务，不重复调用 LLM；
- LLM 打分部分失败不阻塞其余条目，失败条目下次 GET 或下次流水线/CLI 运行时重试；
- 保存终选 > 15 条被截断并返回提示；
- 无终选时 `video:daily` 行为与现网完全一致；
- 前端勾选数量实时校验，超限禁止提交。
