# AI 日报视频化流程设计（横屏 16:9 + edge-tts 旁白）

> 目标：每天自动取最近 20 条已生成中文摘要（`summary_cn`）的 HackNews 数据，转成 4~5 分钟、1920×1080、带中文旁白与字幕的讲解视频。
> 状态：方案设计（不含实现代码）

---

## 1. 输入与输出

| 项 | 内容 |
| --- | --- |
| 输入 | 数据库 `HackNews` 表中最近 20 条 `summary_cn` 非空的记录（按 `id` 倒序取数） |
| 中间产物 | 播讲稿 `script.json`、逐场景配音、逐场景画面、字幕 `srt` |
| 输出 | `output/videos/{date}/daily-report-{date}.mp4`（H.264 + AAC，30fps，1920×1080）+ 封面 `cover.png` |
| 触发 | 手动 CLI 命令 / 每日 cron（在摘要任务 `summarizeLatestAi` 入队并由 worker 消费完成之后） |
| 时长 | 4~5 分钟（播讲稿 900~1200 字，按 edge-tts `+8%` 语速约 5 字/秒估算） |

---

## 2. 整体流水线

```text
HackNews 数据（summary_cn 非空，最近 20 条）
   │
   ├─ P1 取数       Prisma 查询 → 结构化内容（标题/摘要/分类/来源/评分）
   ├─ P2 改写       LLM 生成「播讲稿 + 分镜」→ script.json（含口播文案与画面要素）
   ├─ P3 配音       逐场景 edge-tts 生成 mp3 + 词边界 → 精确时长 + 字幕
   ├─ P4 画面       逐场景按模板渲染 1080p 画面（静态卡片 / 轻动效）
   ├─ P5 合成       ffmpeg 拼接画面 + 混音 + 烧字幕 → mp4
   ├─ P6 质检       时长/黑帧/静音/字幕对齐抽检，生成封面
   └─ P7 归档       落盘 output/videos/{date}/，可选上传飞书/OSS
```

设计原则：**以音频时长为准驱动画面时长**，而不是先定画面再配音，从根本上避免音画不同步。

---

## 3. P1：数据取数

输入是数据库里最近 20 条已有中文摘要的 HackNews 记录，按 `id` 倒序（HackerNews 的 id 随提交时间递增）直接查询，无需二次理解：

```ts
const items = await this.prisma.hackNews.findMany({
  where: { summary_cn: { not: null } },
  select: {
    id: true,
    title: true,
    title_cn: true,
    summary_cn: true,
    url: true,
    domain: true,
    category: true,
    score: true,
  },
  orderBy: { id: 'desc' },
  take: 20,
});
```

结构化对象：

```ts
{
  date: string,           // 视频生成日期
  total: number,          // 本次实际取到的条数（≤20）
  items: [{
    id: number,
    title: string,        // 原文标题
    titleCn: string | null, // 中文标题，缺失时回退 title
    summaryCn: string,    // 中文摘要，口播的唯一事实来源
    url: string | null,
    domain: string | null,
    category: string | null,
    score: number | null
  }],
  byCategory: [{          // 按 category 分组，空分类归入「其他」
    name: string,
    items: [...]
  }],
  top: [{                 // 按 score 倒序取前 3，作为「必看」
    title: string,
    summaryCn: string
  }]
}
```

取数结果不足 3 条时直接失败退出并告警，不使用旧数据凑数。

---

## 4. P2：播讲稿改写（核心环节）

直接把摘要原文读出来会又长又书面。需要一次 LLM 改写，产出**口播稿 + 分镜**。

### 4.1 改写规则（写入 prompt）

- 口语化：短句、少从句；数字和专有名词保留原文，首次出现时给一句解释
- 每场景 ≤ 120 字，一段一个意思，避免"上面提到""如下"
- 不念 URL、不念 emoji、不念 markdown 符号
- 不臆造事实，只允许依据 `summaryCn` 做压缩与转述，不补充摘要之外的信息
- 全片开头 3 秒内必须出现钩子（今天最值得知道的一件事）

### 4.2 分镜预算

| 场景 | 数量 | 单场景时长 | 单场景口播字数 | 画面类型 |
| --- | --- | --- | --- | --- |
| 片头 | 1 | 5s | ~25 | `title` |
| 今日速览 | 1 场（从 20 条中选 8 条轮播） | 50~55s | 8×30 | `bullets` |
| 分类速览 | 4 场（按 `category` 分组，每场挑 2~3 条） | 15~18s | 4×18 | `list` |
| 必看 Top 3 | 3 场 | 30s | ~130 | `article` |
| 趋势总结 | 3 场 | 20s | ~90 | `summary` |
| 片尾 | 1 | 6s | ~20 | `outro` |

合计约 **13 个场景 / 4 分 40 秒**。字数超预算时按"精选条数减半 → 总结减为 1 条"的顺序裁剪，保证总时长稳定。

### 4.3 输出契约 `script.json`

```json
{
  "date": "2026-07-28",
  "title": "每日摸鱼新闻",
  "scenes": [
    {
      "id": "s01",
      "type": "title",
      "heading": "每日摸鱼新闻",
      "subheading": "2026-07-28 · 今日 8 条速报",
      "narration": "打工人好，今天是 7 月 28 日……",
      "bullets": [],
      "sourceHash": "a1b2c3"
    },
    {
      "id": "s02",
      "type": "bullets",
      "heading": "今日速报",
      "narration": "第一条，Vercel 推出 Scriptc……",
      "bullets": [
        "Vercel Scriptc：TS 直接编译成原生二进制",
        "FastJson 1.2.83 爆 RCE，Java 项目快查版本"
      ]
    }
  ]
}
```

`sourceHash` 用于音频/画面缓存：同一段文案重复生成时直接复用，节省 TTS 调用与渲染时间。

---

## 5. P3：edge-tts 配音与字幕

| 项 | 取值 |
| --- | --- |
| 音色 | 主推 `zh-CN-YunxiNeural`（男声讲解感）；备选 `zh-CN-XiaoxiaoNeural` |
| 参数 | `rate=+8%`，`pitch=+0Hz`，`volume=+0%` |
| 调用方式 | Python `edge-tts` CLI，由主流程以子进程调用（仓库已有 `script/py` 先例） |
| 输出 | `audio/s01.mp3` + `audio/s01.words.json`（WordBoundary 时间戳） |

关键处理：

1. **逐场景独立合成**：得到每个场景的真实时长，后续画面时长 = 音频时长 + 0.3s 呼吸停顿。
2. **字幕**：WordBoundary 的 `offset/duration` 是 100ns 单位，转换为句级 SRT（按标点断句，不按词断），中文字幕每行 ≤ 18 字。
3. **背景音乐**：固定 BGM 循环，音量压到 `-24dB`；旁白期间再低 4dB（ffmpeg `sidechaincompress`），片头片尾可提到 `-18dB`。
4. **失败处理**：edge-tts 是非官方接口，需 3 次指数退避重试；连续失败则回退到备选音色，仍失败则中断并告警（不发半成品）。
5. **统一响度**：混音后走 `loudnorm`（I= -16 LUFS），避免不同音色/场景音量跳变。

---

## 6. P4：画面渲染

### 6.1 方案选型

| 方案 | 优点 | 缺点 | 结论 |
| --- | --- | --- | --- |
| A. HTML 模板 + Playwright 截图 + ffmpeg | 仓库已有 `playwright`；CSS 排版强，改样式快 | 只有静态帧，动效依赖 ffmpeg 缩放/淡入 | **v1 采用** |
| B. Remotion（React 帧级动画） | 动效质量最高，时间轴天然对齐 | 引入 Node 渲染链路，出片慢 | v2 升级 |
| C. moviepy / Pillow 纯 Python 合成 | 纯 Python，依赖少 | 排版与中文字体处理麻烦 | 备选/局部 |

### 6.2 v1 渲染策略

- 每个场景一张 1920×1080 的 HTML 页面，用 Playwright 截图（`deviceScaleFactor: 1`）。
- 同一 `type` 共用一套模板，通过 CSS 变量区分分类色（AI/工具/数据库/安全）：
  - `title`：大标题 + 日期 + 副标题，深色渐变底
  - `bullets`：左侧序号列表，逐条高亮（同一张图内的强调色）
  - `list`：分类名 + 4 条标题 + 来源域名
  - `article`：Top 标题 + 3~4 行"为什么值得看"摘要
  - `summary`：大号趋势标题 + 一句话结论
  - `outro`：数据来源 + 关注引导
- 不做动效：每个场景为静态卡片直接呈现（P5 合成时不再加 zoompan/xfade），观感上与 PPT 讲解一致。
- 字体统一 `Noto Sans SC` / `思源黑体`，避免 Windows/Linux 渲染差异。

### 6.3 注意事项

- 截图前 `document.fonts.ready`，防止字体未加载完成就截。
- 页面固定 `width:1920px; height:1080px; overflow:hidden`，禁止滚动条影响截图尺寸。
- 图片素材优先用新闻条目 `url` 抓取 og:image，失败则用分类色 + 图标的纯排版卡片，保证不出现空白。

---

## 7. P5：合成与输出规格

```bash
# 示意：每个场景视频段 = 静态截图 + 对应音频（无动效）
ffmpeg -loop 1 -i frames/s02.png -i audio/s02.mp3 \
  -vf "scale=1920:1080,format=yuv420p" \
  -c:v libx264 -t <audio_dur+0.3> seg-02.mp4

# 串联 + 混音 + 烧字幕
ffmpeg -i concat.txt -i bgm.mp3 -vf "subtitles=subtitles.srt:force_style='FontName=Noto Sans SC,FontSize=26'" ...
```

| 参数 | 值 |
| --- | --- |
| 分辨率 / 帧率 | 1920×1080 / 30fps |
| 视频编码 | H.264 `yuv420p`，CRF 20，`-movflags +faststart` |
| 音频 | AAC 192kbps 48kHz 立体声 |
| 响度 | -16 LUFS |
| 文件名 | `daily-report-2026-07-28.mp4` |

---

## 8. P6：质检与人工复核

自动检查（不合格直接失败，不产出成品）：

- 时长落在 3.5~6 分钟区间
- 无黑帧（`blackdetect`）、无静音超 2s 片段（`silencedetect`）
- 字幕条数与场景数一致，末条字幕结束时间 ≤ 视频时长
- 每个场景音频时长与画面时长误差 < 0.1s

人工复核点（可选开关 `--review`）：

- P2 产出 `script.json` 后暂停，人工确认口播文案（事实准确性最高风险点）
- 成品生成 `preview-15s.mp4` 抽检，再决定是否发布

---

## 9. 目录结构与产物

```text
output/videos/2026-07-28/
├─ raw.json                  # 输入快照（20 条新闻）
├─ script.json               # 播讲稿 + 分镜
├─ audio/
│  ├─ s01.mp3
│  └─ s01.words.json
├─ frames/
│  └─ s01.png
├─ subtitles.srt
├─ cover.png
├─ daily-report-2026-07-28.mp4
└─ meta.json                 # 时长、场景数、TTS 音色、生成耗时
```

---

## 10. 自动化编排

```text
cron 每日 08:30
  → 确保最近 20 条新闻已有 summary_cn（`hacknews -c summarizeLatestAi` 入队 + `summarizeWorker` 消费）
  → 校验 summary_cn 非空的记录数 ≥ 3
  → 运行视频流水线（串行，单并发）
      ├─ 阶段失败 → 重试 1 次 → 仍失败则飞书告警，跳过当日
      └─ 成功 → 写 meta.json + 推送飞书（视频文件/链接）
```

接入点建议：不侵入现有摘要逻辑，独立成一条命令（如 `yarn cli video:daily --date=YYYY-MM-DD`），cron 里在摘要任务完成后串一条命令即可。这样视频随时可以脱离摘要链路单独运行。

---

## 11. 落地里程碑

| 阶段 | 内容 | 验收 |
| --- | --- | --- |
| M1 | P1 取数 + P2 改写，产出 script.json | 用最近 20 条有 `summary_cn` 的新闻跑出 13 个场景、总字数 900~1200 |
| M2 | P3 配音 + 字幕 | 得到逐场景 mp3、srt，时间轴互相对得上 |
| M3 | P4/P5 静态卡片视频 | 出一条完整 mp4，音画对齐、字幕可读 |
| M4 | 动效、BGM、封面、响度 | 观感达到"可发布"水平 |
| M5 | 质检 + cron 接入 + 告警 | 连续 3 天无人值守出片 |

---

## 12. 风险与对策

| 风险 | 影响 | 对策 |
| --- | --- | --- |
| edge-tts 接口不稳定/限流 | 当日无法出片 | 缓存 + 重试 + 备选音色；必要时降级为云 TTS |
| LLM 改写偏离原文 | 事实错误 | 只允许压缩转述、保留原文链接；`--review` 人工确认 |
| 中文字体缺失导致排版错乱 | 画面丑/乱码 | 镜像内固定安装思源黑体，渲染前校验字体 |
| 场景时长波动导致总时长失控 | 4 分钟变 8 分钟 | 字数预算硬约束 + 超长场景自动截断 |
| `summary_cn` 覆盖不足或字段缺失 | 素材不够，无法出片 | P1 校验条数（≥3），不足时提前失败并告警，不阻塞下次调度 |
| 单机渲染慢 | 出片延迟 | 场景级并行渲染（4 并发）+ 场景缓存 |
