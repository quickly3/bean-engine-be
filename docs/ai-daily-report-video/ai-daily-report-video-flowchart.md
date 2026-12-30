# AI 日报视频生成 · 全流程图

> 配套文档：[需求文档](./ai-daily-report-video-pipeline.md) · [交互选题流程](./ai-daily-report-video-selection.md)
> 本文件使用 Mermaid 绘制，GitHub / VS Code（Markdown 预览）可直接渲染。

## 1. 全流程总览（数据采集 → 摘要打分 → 交互选题 → 视频合成）

```mermaid
flowchart TD
    subgraph UP["上游 · 数据采集"]
        A1["getNewStories2<br/>抓取 Hacker News 新故事"] --> A2["transRecords<br/>标题批量翻译"]
        A2 --> A3["cateRecords<br/>AI 分类（含 AI 应用类）"]
    end

    subgraph SUM["摘要队列 · 摘要与打分合并（AI 应用类）"]
        B1["摘要任务入队<br/>HackNewsSummaryQueueService"] --> B2["fetchContentAndSummarize<br/>抓取原文正文并保存 content"]
        B2 --> B3{"抓取成功？"}
        B3 -- "否" --> B4["DeepSeek 搜索<br/>补全摘要素材"]
        B3 -- "是" --> B5
        B4 --> B5["LLM 单次调用<br/>summary_cn 中文摘要<br/>+ 六维打分（impact/novelty/handsOn/<br/>buzz/story/chinaRelevance）"]
        B5 --> B6["summary_cn 写回 HackNews"]
        B5 --> B7{"JSON 解析？"}
        B7 -- "正常 / 修复成功" --> B8["create-only 写入<br/>hack_news_video_analysis"]
        B7 -- "损坏且抢救失败" --> B9["摘要照常落库<br/>打分留给 P0 兜底"]
    end

    subgraph PICK["交互选题（前端）"]
        C1["选题页面<br/>候选按总分排序、可展开摘要"] --> C2{"人工是否终选？"}
        C2 -- "是" --> C3["POST 保存终选<br/>selected = true（上限 15 条）"]
        C2 -- "否" --> C4["无终选名单<br/>进入流水线后走维度分自动筛选"]
    end

    UP --> SUM --> PICK --> PIPE

    subgraph PIPE["视频流水线 video:daily（P0~P6，共 8 阶段）"]
        direction TB
        P0["阶段 1 · P0 维度打分<br/>analyzeCandidates：补齐缺失 dimensions"] --> P1["阶段 2 · P1 取数<br/>昨日 AI 应用类摘要 → raw.json"]
        P1 --> P15["P1.5 筛选<br/>人工终选优先，否则维度分自动筛选"]
        P15 --> P2["阶段 3 · P2 剧本改写<br/>buildScript → script.json"]
        P2 --> PA["阶段 4 · 页面画面<br/>AI 生成各场景 HTML"]
        PA --> P3["阶段 5 · P3 配音与字幕<br/>kokoro / edge_tts → audio/*.mp3 + *.srt"]
        P3 --> P4["阶段 6 · P4 画面截图<br/>Playwright 1920×1080 → frames/*.png"]
        P4 --> P7["阶段 7 · 封面<br/>cover.png"]
        P7 --> P6["阶段 8 · P5/P6 合成与质检<br/>ffmpeg 逐场景合成 + BGM → 成品 mp4"]
    end

    P6 --> OUT["output/videos/{date}/daily-report-{date}.mp4"]
```

## 2. 视频流水线 8 阶段详图（含关键降级路径）

```mermaid
flowchart TD
    S(["video:daily --date {D}<br/>reportDate = D - 1 天"]) --> P0

    subgraph P0["阶段 1 · P0 维度打分（dimensions）"]
        D1{"已有完整六维？"}
        D1 -- "是" --> D2["跳过，不重复生成"]
        D1 -- "否" --> D3["LLM 批量打分（每批 10 条）<br/>只补 dimensions，不覆盖人工终选"]
    end
    P0 --> P1

    subgraph P1["阶段 2 · P1 取数"]
        F1["查询：summary_cn 非空 + AI 应用类 + 候选日整天"] --> F2{"命中 ≥ 3 条？"}
        F2 -- "否" --> F3["抛错，不用旧数据凑数"]
        F2 -- "是" --> F4["结构化 VideoSource<br/>写 raw.json，score 倒序取前 3 为 top"]
    end
    P1 --> P15

    subgraph P15["P1.5 筛选"]
        E1{"终选名单 ≥ 3 条？"}
        E1 -- "是" --> E2["直接使用人工终选<br/>跳过维度分筛选"]
        E1 -- "否" --> E3["filterByTotalScore 自动筛选<br/>totalScore ≥ 70 按总分降序，上限 15 条"]
        E3 -- "查询失败 / 结果 < 3 条" --> E4["回退全量前 15 条"]
    end
    P15 --> P2

    subgraph P2["阶段 3 · P2 剧本改写（buildScript）"]
        G1["摘要截断（内容概述节优先<br/>按码点 safeSlice）"] --> G2["VIDEO_SCRIPT_PROMPT 生成<br/>title + scenes[]"]
        G2 --> G3{"代码硬校验通过？<br/>禁指代词 / 版式结构 / 长度"}
        G3 -- "违规 → 反馈重试（最多 4 次）" --> G2
        G3 -- "4 次后仍违规" --> G4["采用最后一次结果并告警"]
        G3 -- "通过" --> G5["写 script.json"]
        G4 --> G5
    end
    P2 --> PA

    subgraph PA["阶段 4 · 页面画面（art）"]
        H1["AI 依据每条摘要生成<br/>各场景页面 HTML → scene-html/*.html"]
    end
    PA --> P3

    subgraph P3["阶段 5 · P3 配音与字幕（synthesize）"]
        I1["TTS（video.ttsProvider）<br/>kokoro：zf_044 本地合成<br/>edge_tts：Xiaoxiao + 词级时间戳"] --> I2{"主音色 3 次重试成功？"}
        I2 -- "失败" --> I3["切备选音色再 3 次<br/>仍失败 → 阶段失败"]
        I2 -- "成功" --> I4["AI 字幕切分（与配音并发）<br/>16 字上限 / 逐字一致性校验"]
        I4 -- "校验不过" --> I5["回退规则切分<br/>Intl.Segmenter 词边界"]
        I4 -- "通过" --> I6["时间轴对齐（词级 / 比例分配）<br/>audio/{id}.mp3 + {id}.srt"]
        I5 --> I6
    end
    P3 --> P4

    subgraph P4["阶段 6 · P4 画面截图（frames）"]
        J1["Playwright Chromium 截图 1920×1080<br/>等待字体就绪 + __fitStage 自适应<br/>主题 hn-newsprint（HN 橙 + 场景强调色）<br/>→ frames/{id}.png"]
    end
    P4 --> P7

    subgraph P7["阶段 7 · 封面（cover）"]
        K1["渲染 cover.png<br/>标题 + 日期 + 场景数"]
    end
    P7 --> P6

    subgraph P6["阶段 8 · P5/P6 合成与质检（compose）"]
        L1["逐场景合成 segs/{id}.mp4<br/>静态图 + mp3 + 烧录字幕（场景本地时间轴）"] --> L2["concat 拼接 → merged.mp4"]
        L2 --> L3["BGM：循环铺满 + 音量 0.17<br/>柔化均衡 + 人声侧链压低<br/>loudnorm 统一响度"]
        L3 --> L4{"质检"}
        L4 -- "无音频流 / 时长 < 30s" --> L5["失败退出"]
        L4 -- "时长 90~240s 之外" --> L6["告警（不失败）"]
        L4 -- "通过" --> L7["daily-report-{date}.mp4 + meta.json"]
    end
```

## 3. 阶段速查

| 阶段 | 子命令 | 产物 | 关键降级 |
| ---- | ------ | ---- | -------- |
| 1 P0 维度打分 | `dimensions` | `hack_news_video_analysis` 记录 | 已有六维跳过；失败留待补齐，不阻塞 |
| 2 P1 取数 | `fetch` | `raw.json` | 少于 3 条直接抛错 |
| — P1.5 筛选 | （随取数） | id 数组 | 人工终选优先；维度分筛选失败回退全量前 15 条 |
| 3 P2 剧本 | `script` | `script.json` | 最多 4 次校验重试；JSON 损坏自动修复 |
| 4 页面画面 | `art` | `scene-html/*.html` | frames 阶段自动复用已有 HTML |
| 5 P3 配音字幕 | `audio` | `audio/*.mp3` + `*.srt` | 3+3 次重试与备选音色；字幕回退规则切分 |
| 6 P4 截图 | `frames` | `frames/*.png` | 并发渲染；`__fitStage` 防文字过小 |
| 7 封面 | `cover` | `cover.png` | — |
| 8 P5/P6 合成 | `compose` | `daily-report-{date}.mp4` | 质检不过直接失败；90~240s 之外告警 |

> 断点续跑：`--from <阶段|1~8>`（如 `--from audio`）从指定阶段开始，复用已有产物。
