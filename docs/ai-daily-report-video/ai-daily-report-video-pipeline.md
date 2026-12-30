# AI 日报视频生成 · 需求文档（`video:daily`）

> 本文档是 `videoStageService.runAll` 日报视频生成流程的**唯一权威需求文档**，描述当前代码的实际行为与硬性要求。
> 入口命令：`yarn cli video:daily`（全流程）或 `yarn cli video:daily -c <子命令>`（分步调试）。

## 0. 文档维护规则（必须遵守）

1. **任何对本流程需求的修改（提示词规则、阶段行为、产物格式、校验阈值、配置项等），必须同步修改本文档，并反向核对代码实现是否与文档一致。**
2. 修改代码（`src/service/video/*`、`src/commands/video.command.ts`、`src/prompts/video-*.ts`、`src/config/index.ts` 中 `video.*` 配置）时，如涉及需求语义变化，先改文档、再改代码，或同一提交内同时完成。
3. 文档中标注的数值（字数上限、时长阈值、并发数等）均以代码常量为准，修改常量时必须更新文档对应行。

核心代码索引：

| 模块                             | 文件                                                                                |
| -------------------------------- | ----------------------------------------------------------------------------------- |
| CLI 命令与子命令                 | `src/commands/video.command.ts`                                                   |
| 分步调度 / 工作目录              | `src/service/video/videoStage.service.ts`                                         |
| 全流程编排 / 重试 / token 汇总   | `src/service/video/videoPipeline.service.ts`                                      |
| P0 维度打分（dimensions）         | `src/service/hacknews/hackNewsVideoSelection.service.ts`                          |
| P1/P2 取数与剧本                 | `src/service/video/videoScript.service.ts`                                        |
| P3 配音与字幕                    | `src/service/video/videoAudio.service.ts`                                         |
| P4 画面与封面                    | `src/service/video/videoFrame.service.ts`                                         |
| P5/P6 合成与质检                 | `src/service/video/videoCompose.service.ts`                                       |
| 类型与停顿模型                   | `src/service/video/video.types.ts`                                                |
| 提示词（剧本 / 选材 / 字幕切分） | `src/prompts/video-script.prompt.ts`、`src/prompts/video-news-filter.prompt.ts` |
| 配置                             | `src/config/index.ts` 的 `video.*`                                              |

---

## 1. 目标

把数据库中昨日已生成中文摘要（`summary_cn`）的 HackNews AI 应用类新闻，自动转成一条 1920×1080、中文配音 + 烧录字幕的讲解视频（目标时长 1.5~4 分钟），以"边听边读"为结构：每条新闻场景主内容写在画面要点里让观众自读，口播只讲大意与结论；信息量少的 flash 场景以听为主。

设计原则：**以音频真实时长驱动画面时长**（画面 = 音频时长 + 停顿），从源头避免音画不同步。

---

## 2. CLI 入口与子命令

命令：`yarn cli video:daily`（Windows：`npm run cli -- video:daily ...`）

全局选项：

| 选项              | 说明                                                                                      |
| ----------------- | ----------------------------------------------------------------------------------------- |
| `-c, --command` | 子命令，不传时等价于 `all`                                                              |
| `--date`        | 视频日期 `YYYY-MM-DD`，不传用当天                                                       |
| `--thinking`    | 开启 LLM thinking 模式（全流程默认开启；分步子命令不受此选项控制，pipeline 直跑默认关闭） |
| `-s, --scene`   | 仅处理指定场景 id（`segment`/`audio`/`frames` 可用），如 `s01`                    |
| `-f, --from`    | 全流程从指定阶段开始执行：`dimensions`/`fetch`/`script`/`art`/`audio`/`frames`/`cover`/`compose`/`bilibili`/`bilibiliCover` 或 `1~10`，跳过之前的阶段并复用已有产物 |

子命令：

| 子命令          | 阶段    | 行为                                                                             |
| --------------- | ------- | -------------------------------------------------------------------------------- |
| `all`（默认） | P0~P6   | 全流程，产出 mp4 + meta.json                                                     |
| `dimensions`  | P0      | 为视频日期对应候选（视频日期前一天）补齐缺失的 dimensions；已有完整 dimensions 跳过不重复生成，打印候选/跳过/本次生成/失败数量 |
| `fetchRaw`    | —      | 拉取昨日原始新闻行写入 `output/video-news.json`（调试用）                      |
| `fetch`       | P1      | 取数并写 `raw.json`                                                            |
| `script`      | P2      | 取数 + 生成剧本写 `script.json`                                                |
| `segment`     | P3 调试 | 只跑 AI 字幕切分与校验，打印每个场景的 AI 切片 / 校验结论 / 最终切片，不合成音频 |
| `audio`       | P3      | 配音 + 字幕（优先复用 `script.json`，缺失时自动取数生成）                      |
| `art`         | 页面画面 | AI 依据每条新闻摘要生成各场景页面 HTML（frames 渲染时自动复用）               |
| `frames`      | P4      | 场景截图（同上复用剧本）                                                         |
| `cover`       | P4      | 渲染 `cover.png`                                                               |
| `compose`     | P5/P6   | 复用已有截图、配音、字幕合成成片并质检；缺产物时报错并提示先执行对应子命令       |
| `bilibili`    | P7      | 依据剧本与新闻摘要生成 B站投稿信息 `bilibili.md`（标题、简介、分区、标签）    |
| `bilibiliCover` | P8    | AI 生成封面文案并渲染 B站投稿封面 `bilibili-cover.png`（1920×1080）           |
| `help`        | —      | 打印帮助                                                                         |

示例：只调整了语速后，可从配音阶段重跑后续流程：`yarn cli video:daily --date 2026-12-17 --from audio`（等价于 `--from 5`）；只补维度可单独执行 `yarn cli video:daily -c dimensions --date 2026-12-27`（实际处理候选日期 2026-12-26）。

---

## 3. 全流程编排（`runAll` → `VideoPipelineService.run`）

1. 重置并开启 LLM token 统计。
2. 统一 LLM 设置：`modelType`（pipeline 调用参数 > 配置 `video.modelType` > 默认 `flash`）与 `thinking` 写入 script / audio 两个服务，其内部所有 LLM 调用统一使用。
3. 依次执行 10 个阶段：**维度打分（dimensions） → 取数 → 剧本改写 → 页面画面 → 配音 → 画面截图 → 封面 → 合成质检 → B站简介 → B站封面**；传 `--from` 时从指定阶段开始，跳过的阶段直接复用工作目录中已有产物（`raw.json`、`script.json`、`scene-html/*.html`、`audio/*.mp3` + `*.srt`、`frames/*.png`），缺少所需产物时直接报错并提示先执行对应阶段。
4. 每个阶段失败自动**重试 1 次**（`withRetry`），再失败则整个流程失败退出。
5. 成功后写 `meta.json`（date、videoPath、duration、sceneCount、sourceCount、ttsProvider、voice、elapsedMs、bilibiliPath、bilibiliCoverPath、tokenUsage）。
6. 打印 token 用量汇总（调用次数、输入/输出/总 tokens、逐调用明细）。

工作目录：`output/videos/{date}/`，自动创建。

### 3.1 P0 维度打分（`dimensions`）

- 在取数之前执行，调用 `HackNewsVideoSelectionService.analyzeCandidates(reportDate)`；`reportDate = 视频日期 - 1 天`（与候选新闻“昨日”取数口径一致；视频日期缺省为当天时即昨天）。
- 候选口径与 P1 相同：`summary_cn` 非空、`category = AI_APPLICATION`、`createdAt` 在候选日整天。
- **AI 应用类新闻的摘要阶段已合并打分**：摘要队列 worker（`fetchContentAndSummarize`）在生成 `summary_cn` 的同一次 LLM 调用中顺带输出六维打分（提示词 `SUMMARIZE_CONTENT_WITH_SELECTION_PROMPT`），成功后直接写入分析记录（create-only，不覆盖已有记录）。因此本阶段实际只需为摘要早于该功能上线、或合并打分缺失/解析失败的条目补分，绝大多数候选会被直接跳过。
- 只为**缺少分析记录**或 **dimensions 缺失/不完整**的候选调用 LLM 生成：已有完整六维 dimensions 的条目直接跳过，不重复生成；同一天正在执行的打分任务会复用同一个 Promise，避免并发重复调用。
- 已有分析记录但缺 dimensions 时只补齐 `dimensions`，不覆盖原有 `totalScore`、`reason`、`hook` 与人工终选状态 `selected`；无分析记录时创建完整分析记录。
- 模型未返回有效 dimensions 或批次调用失败计入 `failed`，保留待下次运行补齐，不阻塞后续视频生成；数据库/查询异常按阶段级重试处理。
- 维度打分复用选题打分逻辑，固定使用 `flash` + thinking 关闭（与 `ai-daily-report-video-selection.md` 一致），不受流程级 `modelType` / `thinking` 参数影响。
- 本步骤产出是 P1.5 筛选的分数来源（人工终选优先，否则按 totalScore 自动筛选）。

---

## 4. P1 取数（含 P1.5 维度分筛选）

### 4.1 数据来源（`fetchSourceRaw`）

- 表：`HackNews`；条件：`summary_cn` 非空、`category = AI_APPLICATION`、`createdAt` 在**昨日整天**（`moment().subtract(1, 'day')` 的 startOf~endOf day）。
- 排序 `id desc`，**不限制条数**（取昨日全部命中记录）。

### 4.2 结构化（`VideoSource`）

- 映射为 `VideoSourceItem`（id、title、titleCn、summaryCn、url、domain、category、score）。
- **少于 3 条直接抛错**，不使用旧数据凑数。
- 按 score 倒序取前 3 为 `top`。
- 产出写 `raw.json`（`{ date, total, items, top }`）。

### 4.3 筛选（P1.5，`filterByTotalScore` 与人工终选优先）

- **人工终选优先**：先查询 `hack_news_video_analysis` 表中 `reportDate = 昨日 && selected = true` 的记录（交互选题流程保存，见 `ai-daily-report-video-selection.md`）；命中且合法 id ≥ 3 条 → 直接作为筛选结果，**跳过自动筛选**。
- 无终选记录或终选 < 3 条 → 回退 **P0 维度分自动筛选**（代码 `filterByTotalScore`，纯数据库查询，不调用 LLM）：查询 `hack_news_video_analysis` 表昨日全部记录的 `totalScore`（六维加权 0~100 分），保留 `totalScore ≥ 70`（代码 `MIN_TOTAL_SCORE = 70`）的条目并按总分**降序**排序，**最多保留 15 条**（代码 `MAX_SELECTED_NEWS = 15`）。
- 无分析记录或 `totalScore` 为 0（默认值）的条目视为未打分，直接排除；`totalScore` 打分口径已隐含"是否适合口播"（低于 50 分即讨论帖/论文/小版本迭代等内容），无需再调用 LLM 判断。
- 返回 id 数组，后续按 id 过滤候选集。
- 失败兜底：数据库查询失败 → 取前 15 条全量；筛选结果 < 3 条 → 回退全量。

---

## 5. P2 剧本改写（`buildScript`）

### 5.1 输入预处理

- 摘要截断：单条摘要超过 2400 字时，优先提取"## 内容概述"整节（无该标题时取第一段）；概述段 < 200 字时回退整体截断。
- 按**码点**截断（`safeSlice`），避免切开 emoji 代理对产生非法 JSON。

### 5.2 生成与校验闭环

- 提示词 `VIDEO_SCRIPT_PROMPT`，要求输出 `{ title, scenes[] }` JSON（场景字段：id、type、heading、subheading?、narration、bullets）。
- 最多 **4 次尝试**（`MAX_SCRIPT_ATTEMPTS = 4`）：每次解析后跑两类校验， violations 作为反馈拼进下一轮提示词；4 次后仍有违规则**采用最后一次结果**并告警。
- 解析容错：剥 markdown 代码块、提取首尾大括号；JSON 损坏时自动修复（字符串内裸换行/制表符、尾逗号）后重试。
- 场景数 < 3 直接抛错；未知 `type` 归为 `summary`；`narration` 为空的场景剔除；`id` 缺失时按序号补 `s01`；`sourceHash` = narration 的 sha1 前 8 位（由代码补齐，当前仅作场景标识，未启用配音缓存）。
- 标题缺省 `Hacknews AI日报 · {date}`；`title` 场景固定为"Hacknews AI日报"。

### 5.3 校验规则（代码硬校验）

1. **指代规则**：`BANNED_REFERENCE_PATTERN` 扫描 narration 与 bullets，命中"它/它们/这家/这款/该产品/上述/上一条/前面提到/接下来我们看"等即违规。
2. **结构规则**：
   - 趋势总结（summary）**≤ 2 个**；
   - heading 去空白后不得重复（同一新闻全片只讲一次）；
   - 新闻场景（article/stat/quote/compare/timeline/steps/flash/bento/metrics/factsheet/checklist）`narration` 长度 > **70 字**违规（提示词要求 ≤ 60 字，代码容忍到 70）；
   - `article` bullets 4~8 条且每条 ≤ 60 字；`timeline`/`steps` bullets 3~6 条且每条 ≤ 60 字；`flash` bullets 2~4 条且每条 ≤ 60 字；`stat` bullets 3~5 条（主数字、含义、支撑要点），支撑要点每条 ≤ 60 字；`quote` bullets 3~5 条（引言、说话人、背景要点），背景要点每条 ≤ 60 字；`summary` bullets 4~6 条（核心判断 + 支撑信号/证据），每条 ≤ 60 字；
   - 结构化卡片版式条数与字段校验：`bento` 4~6 条且每条"标签|正文"、`metrics` 3~4 条且每条"数值|指标名|说明"、`factsheet` 4~8 条且每条"字段|内容"、`checklist` 3~5 条且每条"标题|说明"，且每条 ≤ 60 字。

### 5.4 提示词核心需求（`VIDEO_SCRIPT_PROMPT`，验收口径）

- **指代与命名（最高优先级）**：禁代词；首次提及必须写完整名称并交代归属（"OpenAI 的 Sora"）；每个场景独立成篇，禁回指前文，允许向前留扣子；bullets 必须是"谁 + 做了什么"的完整短句。
- **数字与事实**：只依据 summary 转述，不臆造；英文数量缩写 B=十亿、M=百万、K=千，先换算数量级再逐位读出，拿不准就改用概数；信息不足直接舍弃该条新闻。
- **口播读法（仅 narration，bullets 保留书面写法）**：数字一律转中文口语，不出现阿拉伯数字、百分号、货币符号和英文单位（52%→"百分之五十二"，$1.2B→"十二亿美元"，3x→"三倍"，1/3→"三分之一"，3.14→"三点一四"，10-20→"十到二十"），长数字优先改概数；片头固定日期句沿用阿拉伯数字写法。专有名词按中文习惯读：通用缩写用中文全称（LLM→"大语言模型"，API→"接口"，SDK→"开发工具包"，UI→"界面"）；版本号/连字符/斜杠口语化（GPT-5→"GPT 五"，A/B→"A、B"）；生僻缩写不逐字母拼读、不念括号下划线；无通行中文说法的英文名保留原名并补一句身份说明。
- **口语化**：短句（一句尽量 ≤ 20 字）、双音词、主动语态、口语引导词每场景 ≤ 1 处；禁书面连接词；不念 URL/emoji/markdown。
- **结构**：片头 1（title）→ 每条新闻一个场景（article/stat/quote/compare/timeline/steps/flash/bento/metrics/factsheet/checklist，不再区分头条深讲与快拍）→ 趋势总结 1~2（summary）→ 片尾 1（outro）；禁止多条新闻合并罗列的场景。
- **版式选择**：AI 根据 `summaryCn` 内容特征自行决定 type 并按该 type 的 bullets 数据格式输出：并列看点/特性/反应→bento；3~4 个可对比数字指标→metrics；规格/定价/版本等字段-值→factsheet；建议/风险/行动清单→checklist；单一突出数字→stat；金句/观点→quote；对比→compare；时间线→timeline；步骤/流程→steps；叙述→article；信息较少、只能提炼 2~4 条要点→flash。全片版式尽量多样，同一版式不连续超过 2 次，不要整片都用 article/flash；摘要细节丰富、值得展示 4 条以上信息点时优先用卡片式版式。
- **bullets 数据格式**：bento 每条"标签|正文"（标签 ≤ 8 字、正文 ≤ 50 字）；metrics 每条"数值|指标名|说明"（指标名 ≤ 12 字、说明 ≤ 30 字）；factsheet 每条"字段|内容"（字段 ≤ 8 字、内容 ≤ 50 字）；checklist 每条"标题|说明"（标题 ≤ 10 字、说明 ≤ 50 字）；stat 3~5 条（第 1 条主数字、第 2 条含义、第 3~5 条支撑要点 ≤ 60 字）；quote 3~5 条（第 1 条引言、第 2 条"说话人，身份"、第 3~5 条背景要点 ≤ 60 字）；summary 4~6 条（第 1 条核心判断 ≤ 50 字，第 2~6 条支撑信号或证据 ≤ 60 字）；compare 每条"标题|说明"；timeline 每条"时间|事件"；steps 每条动词开头 ≤ 40 字；flash 2~4 条具体事实。
- **画面详情**：摘要详情（内容概述、关键要点/特性、数据、机制、对比、风险与局限等）尽量多提取进 bullets，信息丰富时 article 写满 6~8 条；narration 只讲大意，不因展示详情而拉长口播。
- **片头**：只有一句固定开场白"今天是{X年X月X日}，欢迎收看Hacknews AI日报"；不设钩子/悬念/趋势预告，也不加其他寒暄，开场白后直接进入第一条新闻。
- **趋势总结**：必须提炼规律或给出新判断，不得复述新闻；核心判断写在 bullets 第 1 条，第 2~6 条用具体信号或证据支撑，不能只写一行标题。
- **片尾**：一句明日预告/悬念 + 一句观众引导，禁收尾套话。
- narration 总字数目标 600~900 字。

产出写 `script.json`。

---

## 6. P3 配音与字幕（`synthesize`）

### 6.1 配音（kokoro / edge_tts）

- 提供方由 `video.ttsProvider`（`VIDEO_TTS_PROVIDER`）控制，默认 `kokoro`，可选 `edge_tts`。**切换只需修改 `VIDEO_TTS_PROVIDER` 一行**：各提供方音色独立保存，互不影响。
- **Kokoro（默认）**：通过本地 Python 子进程调用 `kokoro` + `misaki[zh]`，模型为 `hexgrad/Kokoro-82M-v1.1-zh`。
  - 默认主音色 `zf_044`、备选音色 `zf_001`，语速 `video.kokoroSpeed`（`VIDEO_KOKORO_SPEED`，默认 `1.0`），推理设备 `video.kokoroDevice`（默认 `cpu`）。
  - 支持中英混读：将 misaki 英文 G2P 作为 `en_callable` 注入中文管线，避免英文单词被移除。
  - 仅裁掉首尾静音（保留 50ms 缓冲），输出统一为 24kHz 单声道 mp3（128kbps）。Kokoro 不提供词级时间戳。
  - 模型目录 `video.kokoroModelDir`（默认 `~/.cache/kokoro/Kokoro-82M-v1.1-zh`，需包含 `config.json`、`kokoro-v1_1-zh.pth`、`voices/{voice}.pt`）；Python 依赖目录 `video.kokoroDepsPath`（默认 `~/.cache/kokoro/deps`，通过子进程 `PYTHONPATH` 注入）。模型目录不存在时阶段直接报错并提示检查 `VIDEO_KOKORO_MODEL_DIR`。
- **edge-tts**：通过 Python 子进程调用 `edge_tts`（内嵌脚本），`boundary="WordBoundary"` 同步采集**词级时间戳**（存 `audio/{id}.mp3.words.json`）。
  - 默认主音色 `VIDEO_EDGE_VOICE`=`zh-CN-XiaoxiaoNeural`、备选 `VIDEO_EDGE_FALLBACK_VOICE`=`zh-CN-XiaoyiNeural`，语速 `video.rate`（`VIDEO_TTS_RATE`，默认 `+0%`）。
- **兼容旧配置**：未设置提供方专属音色变量时回退 `VIDEO_VOICE` / `VIDEO_FALLBACK_VOICE`。
- 重试：单音色最多 3 次（退避 2s×次数；Kokoro 单次超时 300s，edge-tts 单次超时 120s）；主音色 3 次全败 → 切备选音色再来 3 次；仍失败则该阶段失败。
- 各场景 mp3 写入 `audio/{id}.mp3`，narration 文本副本 `{id}.mp3.txt`。切换到 Kokoro 时会删除旧的 `{id}.mp3.words.json`，避免误用 edge-tts 旧时间轴。

### 6.2 AI 字幕切分与校验

- 所有场景 narration 一次性交给 LLM（`VIDEO_SUBTITLE_SEGMENT_PROMPT`，参考 Netflix 中文规范），与配音**并发**执行；返回 `{ segments: { 场景id: [字幕...] } }`。
- 校验（不通过回退规则切分）：
  1. 标点清理：仅保留 `？！…` 且必须句末，句号/逗号/冒号等不上屏；任何一条不得以标点开头；
  2. 单条 > **16 字**（`MAX_CUE_CHARS`）按语义边界拆分修复；修复后仍超长 → 整场回退；
  3. 合并 1~2 字碎片；英文/数字相邻拼接补空格；英文名被拆到两条时重新归并（`rebalanceLatinRuns`）；
  4. 去标点后必须与原文**逐字一致**（防 LLM 改写/漏字），不一致 → 整场回退。
- 规则兜底切分（`splitNarration`）：句末标点断句 → 超长句用 `Intl.Segmenter` 词边界 + 断点质量分级（句末/中英边界 > 空格/连词前 > 词边界；禁则：拆英文单词、拆中文数字与单位、标点行首、开引号后断行）递归二分。

### 6.3 时间轴对齐

- 优先**词级对齐**（仅 edge-tts）：WordBoundary 词序列去标点后与 narration 一致才可用，否则回退**比例分配**（字数加权 + 英文半权重 + 句末加成 2；最短展示 1s 向相邻借时，末条对齐音频结尾）。
- **Kokoro 模式**：无词级时间戳，所有场景直接使用比例分配；日志显示“比例分配”，不再逐场景输出词级时间戳缺失告警。
- 句间停顿：旧字幕额外停留 `video.subtitleTailMs`（默认 150ms）后切换；句内延到下一条开始保持连续。
- 超过 **11 字/秒**（`MAX_CPS`）的字幕打告警日志。
- 边界吸附：切分边界落在词中间时整词归并到前一条，保证字幕永不拆词。

### 6.4 停顿模型（与 P5 合成必须一致）

- 场景间固定呼吸停顿 `SCENE_PADDING_SECONDS = 0.3s`。

### 6.5 字幕产物

- 逐场景：`audio/{id}.srt`（时间轴相对场景起点，烧录用）。
- 全局：`subtitles.srt`（全片时间轴）+ `subtitles.txt`（同源纯文本，一行一条带时间，便于比对）。

---

## 7. P4 画面与封面（`renderScenes` / `renderCover`）

- Playwright Chromium 截图，**1920×1080**、`deviceScaleFactor: 1`；截图前等待 `document.fonts.ready` 并执行 `__fitStage()`：内容超出 `1640×808` 内容区时，先给 `.fit` 加 `.fit-compact` 收紧间距与次级字号，仍放不下才整体等比缩小，尽量避免整页文字被缩得过小。
- 每个场景一张：`frames/{id}.png`；封面：`cover.png`（标题 + 日期 + 场景数）。
- 并发模式（`video.concurrency` > 1）：多 Page 同时渲染；并发 = 1 时逐张渲染且每张间隔 `video.sceneDelayMs`（默认 800ms，便于观察）。
- 浏览器可执行文件选择顺序：`video.chromiumExecutable` 显式配置 > 有头模式用本机 ms-playwright 完整版 Chromium（headless shell 不支持有头）> 无头模式用项目 `.browsers` 下的 headless shell。
- `video.headless` 控制是否有头（默认 true）。
- 场景版式由 `scene.template.ts` 按 `scene.type` 渲染（title/bullets/list/article/summary/outro/flash/stat/quote/compare/timeline/steps/bento/metrics/factsheet/checklist）；`article`/`flash` 采用双栏编号卡片（`.briefgrid`），bento 为便当格卡片、metrics 为指标卡、factsheet 为字段表、checklist 为对勾清单卡；`stat` 为左数字/右支撑要点的双栏结构；`quote` 为左引文/右背景要点的双栏结构；`summary` 为顶部标题 + 核心判断条 + 支撑信号卡片的趋势板。
- 主题包 `hn-newsprint` 统一定义报头、幽灵序号、章节进度条与全部场景版式：暖白纸底、无衬线粗体层级、卡片式信息块；全局字体使用 `Noto Sans SC`（思源黑体）为主字体，`Microsoft YaHei` 兜底；全站不使用斜体字（含 `em`/`i` 等标签）。
- 主题配色采用「HN 橙品牌色 + 场景强调色」：`title/outro/article/flash/bento/bullets/list` 用 HN 橙，`metrics/stat` 用钴蓝，`timeline/steps/checklist/summary` 用青绿，`compare` 用紫罗兰，`factsheet` 用琥珀，`quote` 用莓红；报头、章节进度条和封面保持品牌橙统一，幽灵序号、顶部色条、背景柔光随场景强调色变化；bento / metrics / brief / summary 卡片内部按序轮换橙、蓝、青、琥珀、莓红、紫色，compare 左右两栏分别为蓝/莓红双色。
- 字号可读性基线（1920×1080）：`h2` 68px、`sub` 30px、`rowtext` 33px（compact 30px）、`brieftext` 29px（dense 26px）、`bentotext` 28px、`factval` 29px（dense 26px）、`tltext` 31px、`metricdesc` 26px、`sumtext` 27px；`statnum` 默认 164px、`huge` 改为相对字号 1.28em；`__fitStage` 仅在极端超长页面启用 `.fit-compact` 后才做整体缩放。
- 页面 HTML 提示词（`VIDEO_SCENE_HTML_PROMPT`）与代码校验共同约束：禁止内联 `font-size` 小于 26px；一页最多 1 个 `.statnum` 且 ≤3 条支撑要点；常规页面 ≤3 个内容块，超过 5 条要点用 `.rows.two-col` 两栏或双栏卡片；颜色由主题自动分配，`.accent` 每页仅强调 2~4 处。
- 场景模板只渲染 heading/subheading/bullets 等画面元素，不渲染 `narration` 文本；`narration` 仅通过 P5 底部烧录字幕呈现。

---

## 8. P5/P6 合成与质检（`compose`）

### 8.1 逐场景片段合成

```text
静态图 -loop 1 @30fps + 场景 mp3
  -vf scale=1920:1080,format=yuv420p,subtitles=audio/{id}.srt:force_style=...
  -af apad  -t 音频时长+0.3s
  -c:v libx264 -preset veryfast -crf 20
  -c:a aac -b:a 192k -ar 48000 -ac 2
  → segs/{id}.mp4
```

- **字幕按场景本地时间轴逐片段烧录**，杜绝全局时间轴累积漂移。
- 字幕样式（ASS）：`Microsoft YaHei`、`FontSize=18`（ASS 384×288 坐标系按 3.75 倍缩放后约 67px）、深色字 `#141414`、无描边无阴影、底部居中 `MarginV=16`、`WrapStyle=2` 禁自动换行（配合单条 16 字上限保证永远单行）。
- `apad` 把音频补齐到片段时长，保证音视频流等长。

### 8.2 拼接、背景音乐与响度

- `concat.txt` → ffmpeg concat（`-c copy`）→ `merged.mp4`。
- 背景音乐：默认读取 `assets/audio/news-bgm.mp3`（可用 `VIDEO_BGM_PATH` 替换；文件缺失或 `VIDEO_BGM_VOLUME=0` 时自动跳过），循环铺满全片、裁到成片时长，音量 `video.bgmVolume`（默认 `0.17`），淡入 1.5s、淡出 3s。
- BGM 柔化均衡：固定串联 `highpass=f=90,equalizer=f=3200:t=q:w=1.2:g=-3.5,treble=g=-2.5:f=6000`，切掉低频浑浊、压低抢口播的 3kHz 中高频与刺耳高频；节奏较密、音色偏亮的曲目也能保持不吵闹。
- 人声音量：`video.voiceVolume`（默认 `0.75`，约 -2.5dB）在侧链检测之后、混音之前施加，只降低人声比例、不影响侧链压低 BGM 的强度，让 BGM 相对更清晰。
- 人声侧链压低：`sidechaincompress=threshold=0.035:ratio=3.5:attack=20:release=650:makeup=1`，人声出现时自动压低 BGM（口播时比人声低约 16–17dB），适度延长的 release 避免句间停顿音乐回弹造成“一涌一涌”的抽吸感，保证口播清晰。
- 统一响度：人声与 BGM `amix` 后执行 `loudnorm=I=-16:TP=-1.5:LRA=11`，视频流 copy，`+faststart`。
- 成品：`daily-report-{date}.mp4`。

### 8.3 质检（不合格直接失败）

- 成品文件存在；
- 必须含音频流；
- 时长 ≥ **30s**，否则抛错；
- 时长不在 **90~240s**（1.5~4 分钟）区间时告警（不失败）。

---

## 9. B站发布物料（P7 `bilibili` / P8 `bilibiliCover`）

合成质检之后执行，为当期成片生成可直接用于 B站投稿的信息文件（Markdown）与封面，减少上传时手动填写标题、简介、分区、标签与制作封面的成本。

### 9.1 输入与提示词

- 输入：`script.json`（日期、标题、全部场景的 heading/narration/bullets）与 `raw.json`（高分新闻摘要，单条截断 300 字；缺失时不影响生成）。
- 逐场景读取 `audio/{id}.mp3` 真实时长（`probeDuration`）累加（含 `SCENE_PADDING_SECONDS` 停顿），换算为每个场景的起始时间码 `MM:SS` 写入输入；配音产物缺失时时间码降级为顺序示意，不报错。
- 提示词 `VIDEO_BILIBILI_DESC_PROMPT`，要求输出 `{ title, desc, 分区, 二级分区, 标签 }` JSON；解析复用 `parseModelJson` 容错（剥代码块、修复裸换行/尾逗号）。

### 9.2 输出格式与硬约束（代码归一化）

产出为 **Markdown 文件 `bilibili.md`**（LLM 仍返回 JSON 解析，仅落盘格式为 Markdown），分节展示便于直接复制到投稿表单：

```markdown
# B站投稿信息（{date}）
## 标题
{title} 【Hacknews AI 日报 {date}】
## 简介
{desc}
## 分区
- 一级分区：{分区}
- 二级分区：{二级分区}
## 标签
{标签，顿号分隔}
```

字段硬约束：

| 字段       | 约束                                                                                     |
| ---------- | ---------------------------------------------------------------------------------------- |
| `title`  | 主标题 ≤ 52 字（按码点截断），缺省回退剧本标题；落盘时统一拼接为「{title} 【Hacknews AI 日报 {date}】」，整体不超过 B站标题 80 字上限 |
| `desc`   | ≤ 2000 字（按码点截断）；结构：开头看点 → 「本期内容」时间线清单（`MM:SS 标题——一句话看点`）→ 固定的数据来源与 AI 生成声明两行 |
| `分区`   | 一级分区仅允许「科技」/「知识」，非法值回退「科技」                                          |
| `二级分区` | 必须属于所选一级分区（科技：人工智能/科技资讯/编程技术/计算机技术；知识：科技科普/科学科普），非法值回退「科技资讯」 |
| `标签`   | 最多 10 个、每个 ≤ 20 字（按码点截断）；自动拆分混入的分隔符（逗号/顿号等）、去重，不足 10 个时用固定流量词补齐 |

- 产出写 `bilibili.md`，并在 `meta.json` 中记录 `bilibiliPath`。
- **失败降级**：LLM 调用或解析失败时不阻塞主流程，回退规则生成（标题用剧本标题，简介由场景标题清单 + 固定声明拼接，分区/标签取默认值）。
- 单独调试：`yarn cli video:daily -c bilibili --date <date>`（需已有 `script.json`）。

### 9.3 P8 B站封面（`bilibiliCover`，`bilibili-cover.png`）

- **文案生成**：提示词 `VIDEO_BILIBILI_COVER_PROMPT`，输入剧本标题与新闻场景清单（heading + narration），输出 `{ headline, subline, tags }` JSON，解析复用 `parseModelJson` 容错；LLM 失败回退规则生成（主标题取第一条新闻 heading，副标题「日期 · 今日 N 条精选」，标签留空隐藏）。
- **文案硬约束**（代码按码点截断）：主标题 ≤ 24 字符（汉字 8~16 为宜）、副标题 ≤ 24 字符、标签 ≤ 4 个且每个 ≤ 12 字符（自动拆分隔符、去重）。
- **渲染**：固定模板 `bilibili-cover.template.ts`（1920×1080，16:9），沿用 hn-newsprint 视觉（暖白纸底、HN 橙锚点、纯无衬线、无斜体）。为适配 B站手机端按中央 4:3 区域自动裁剪封面，核心信息（品牌栏 + 日期胶囊、橙色 kicker、超大主标题（按字长分档 150/120/100px，超版面时 `__fitStage` 整体等比缩小）、橙色分隔条、副标题、亮点标签胶囊、右下「今日 N 条精选」徽标）全部落在中央 1440×1080 安全区内；左右各 240px 为纯装饰边距（竖排品牌文字、橙色竖条、AI 水印字），仅桌面 16:9 完整视图可见，手机端裁剪后自然消失。
- 产物：`bilibili-cover.png`（投稿用）与 `bilibili-cover.html`（调试用源文件）；`meta.json` 记录 `bilibiliCoverPath`。
- 渲染失败按阶段级重试 1 次，仍失败则整体退出（文案失败不阻塞，渲染失败阻塞）。
- 单独调试：`yarn cli video:daily -c bilibiliCover --date <date>`（需已有 `script.json`）。

---

## 10. 产物目录

```text
output/videos/{date}/
├─ raw.json                  # P1 输入快照
├─ script.json               # P2 播讲稿 + 分镜
├─ audio/
│  ├─ {id}.mp3               # 逐场景配音
│  ├─ {id}.mp3.txt           # narration 文本副本
│  ├─ {id}.mp3.words.json    # edge-tts 词级时间戳（Kokoro 模式不产出）
│  └─ {id}.srt               # 逐场景字幕（本地时间轴，烧录用）
├─ frames/{id}.png           # 逐场景画面
├─ cover.png                 # 封面
├─ segs/{id}.mp4             # 逐场景片段（含烧录字幕）
├─ concat.txt                # 拼接清单
├─ merged.mp4                # 拼接中间产物
├─ subtitles.srt             # 全局字幕
├─ subtitles.txt             # 全局字幕纯文本副本
├─ daily-report-{date}.mp4   # 成品
├─ bilibili.md               # P7 B站投稿信息（Markdown：标题/简介/分区/标签）
├─ bilibili-cover.png        # P8 B站投稿封面（1920×1080）
├─ bilibili-cover.html       # P8 封面 HTML 源文件（调试用）
└─ meta.json                 # date/videoPath/duration/sceneCount/sourceCount/ttsProvider/voice/elapsedMs/bilibiliPath/bilibiliCoverPath/tokenUsage
```

背景音乐素材位于 `assets/audio/news-bgm.mp3`：当前曲目为 Ahjay Stelino 的「Summer's Here」（Mixkit 来源，Folk Pop，Carefree / Motivational / Acoustic Guitar，1:36，整体响度 -12.9 LUFS；Mixkit Stock Music Free License，允许在线视频/播客/社媒/广告等商用场景且免署名；不可用于电视广播、CD/DVD、游戏，也不可将其单独转售或重混为音乐发行）。该曲比原「Piano Reflections」（备份于 `assets/audio/news-bgm.piano-reflections.bak.mp3`）更活泼轻快，二者响度接近（-13.0 LUFS），`video.bgmVolume` 默认 `0.17` 无需调整；曲目短于成片时靠循环铺满。替换时优先选时长 ≥ 成片时长、无人声、节奏平稳的曲目，并同步核对授权；不同曲目响度差异较大，换曲后需同步调整 `video.bgmVolume`。

---

## 11. 配置项（`src/config/index.ts` → `video.*`）

| 配置键                       | 环境变量                      | 默认值                     | 说明                                 |
| ---------------------------- | ----------------------------- | -------------------------- | ------------------------------------ |
| `video.python`             | `VIDEO_PYTHON`              | `python`                 | edge-tts 的 Python 解释器            |
| `video.ttsProvider`        | `VIDEO_TTS_PROVIDER`        | `kokoro`                 | 配音提供方：`kokoro` / `edge_tts`（切换只需改这一行） |
| `video.voice`              | `VIDEO_KOKORO_VOICE` / `VIDEO_EDGE_VOICE` / `VIDEO_VOICE` | `zf_044`（Kokoro）/ `zh-CN-XiaoxiaoNeural`（edge-tts） | 当前提供方主音色；提供方专属变量优先，旧 `VIDEO_VOICE` 兜底 |
| `video.fallbackVoice`      | `VIDEO_KOKORO_FALLBACK_VOICE` / `VIDEO_EDGE_FALLBACK_VOICE` / `VIDEO_FALLBACK_VOICE` | `zf_001`（Kokoro）/ `zh-CN-XiaoyiNeural`（edge-tts） | 备选音色；同上优先级 |
| `video.rate`               | `VIDEO_TTS_RATE`            | `+0%`                    | edge-tts 语速                        |
| `video.kokoroPython`       | `VIDEO_KOKORO_PYTHON`       | `VIDEO_PYTHON` 或 `python` | Kokoro 的 Python 解释器              |
| `video.kokoroDepsPath`     | `VIDEO_KOKORO_DEPS_PATH`    | `~/.cache/kokoro/deps`   | Kokoro Python 依赖目录（注入 PYTHONPATH） |
| `video.kokoroModelDir`     | `VIDEO_KOKORO_MODEL_DIR`    | `~/.cache/kokoro/Kokoro-82M-v1.1-zh` | Kokoro 模型目录（config、权重、voices） |
| `video.kokoroDevice`       | `VIDEO_KOKORO_DEVICE`       | `cpu`                    | Kokoro 推理设备                      |
| `video.kokoroSpeed`        | `VIDEO_KOKORO_SPEED`        | `1`                      | Kokoro 语速倍率                      |
| `video.chromiumExecutable` | `VIDEO_CHROMIUM_EXECUTABLE` | —                         | Chromium 路径显式指定                |
| `video.headless`           | `VIDEO_HEADLESS`            | `true`（`false` 除外） | 是否无头                             |
| `video.sceneDelayMs`       | `VIDEO_SCENE_DELAY_MS`      | `800`                    | 逐张渲染模式间隔                     |
| `video.concurrency`        | `VIDEO_CONCURRENCY`         | `4`                      | 配音/截图并发数                      |
| `video.subtitleTailMs`     | `VIDEO_SUBTITLE_TAIL_MS`    | `150`                    | 句间停顿旧字幕额外停留               |
| `video.modelType`          | `VIDEO_MODEL_TYPE`          | `flash`                  | 全流程 LLM 模型（`flash`/`pro`） |
| `video.frameTheme`         | `VIDEO_FRAME_THEME`         | `hn-newsprint`           | 场景页面主题包                       |
| `video.bgmPath`            | `VIDEO_BGM_PATH`            | `assets/audio/news-bgm.mp3` | 背景音乐文件路径（相对项目根目录）  |
| `video.bgmVolume`          | `VIDEO_BGM_VOLUME`          | `0.17`                   | 背景音乐线性音量（`0` 关闭 BGM）     |
| `video.voiceVolume`        | `VIDEO_VOICE_VOLUME`        | `0.75`                   | 人声线性音量（混音前施加，`1` 为原始响度） |

---

## 12. 失败处理与降级策略汇总

| 环节                        | 失败处理                                                               |
| --------------------------- | ---------------------------------------------------------------------- |
| 阶段级（P0~P6）             | 重试 1 次，再失败整体退出                                              |
| P0 维度打分（dimensions）   | 已有完整 dimensions 跳过；LLM 批次失败/无效结果计入 failed 并保留待补齐，不阻塞主流程；数据库/查询异常重试 |
| P1 取数 < 3 条              | 直接抛错                                                               |
| P1.5 维度分筛选：数据库查询失败 | 取前 15 条全量；筛选后 < 3 条回退全量                                  |
| P2 剧本                     | 最多 4 次，带违规反馈重试；仍违规采用最后一次并告警；JSON 损坏自动修复 |
| P2 摘要超长                 | 概述段提取 → 码点安全截断                                             |
| P3 TTS                      | 3 次退避重试 → 备选音色再 3 次；Kokoro 模型目录缺失直接报错             |
| P3 AI 字幕切分失败/校验不过 | 回退规则切分（`segment` 子命令可单独调试定位）                       |
| P3 词级时间戳缺失/校验不过  | 回退比例分配                                                           |
| P4 字体未加载               | 截图前等待 `document.fonts.ready`                                    |
| P5 缺产物                   | `compose` 报错并提示先执行 `-c frames` / `-c audio`              |
| P6 时长 < 30s / 缺音频流    | 抛错，不产出成品                                                       |
| P6 时长出 1.5~4 分钟区间    | 告警不失败                                                             |
| P7 B站简介 LLM 失败         | 回退规则生成默认投稿信息，不阻塞主流程；分区/标签取默认值               |
| P8 B站封面文案 LLM 失败     | 回退规则文案（首条新闻标题 + 默认副标题，标签隐藏），不阻塞主流程       |
| P8 B站封面渲染失败          | 阶段级重试 1 次，再失败整体退出                                        |
