# 视频流水线 Prompt 优化参考资料

优化 `VIDEO_NEWS_FILTER_PROMPT`（新闻筛选）与 `VIDEO_SCRIPT_PROMPT`（口播脚本）时调研的
外部 skill 与方法论，原文要点摘录保存于此，便于后续迭代时查阅。

| 文件 | 用途 | 应用于 |
|---|---|---|
| [ai-news-filter.md](./ai-news-filter.md) | AI 新闻筛选/选题 skill 的评分 rubric 与过滤策略 | `src/prompts/video-news-filter.prompt.ts` |
| [video-script.md](./video-script.md) | 口播/短视频脚本的钩子、留存结构与口语化规则 | `src/prompts/video-script.prompt.ts` |

整理日期：2026-12-01
