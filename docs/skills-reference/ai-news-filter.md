# AI 新闻筛选 Skill 参考

用于优化 `VIDEO_NEWS_FILTER_PROMPT`（筛选适合口播视频的 AI 新闻）。
核心借鉴：**评分 rubric + 质量门槛（阈值）+ 显式剔除清单 + 去重策略**。

---

## 1. LobeHub: ai-news（AI Industry News Scanner）

来源: <https://lobehub.com/skills/zlatkov-agent-skills-ai-news>
GitHub: <https://github.com/zlatkov/agent-skills/tree/master/skills/ai-news>

### 分类体系（每条新闻归入唯一类别）

| 类别 | 覆盖内容 |
|---|---|
| M&A | 并购、收购、acqui-hire |
| Funding | 融资轮次、估值、IPO |
| Product Launch | 新产品/功能/服务上线 |
| Model Release | 基础模型、微调模型、模型更新、benchmark |
| AI Engineering | 开发者工具、框架、工程实践 |
| Research | 论文、研究突破 |
| Regulation | 法规、政策、监管 |
| Partnership | 合作、联盟 |
| Open Source | 开源发布、社区项目、开放权重 |
| Industry | 裁员、市场分析、其他商业新闻 |

### 1-10 评分 rubric（本项目的门槛设计直接来源）

- **1-3**：与 AI 勉强相关，信号弱
- **4-5**：相关但非重大
- **6-7**：值得关注的发展
- **8-9**：重大发布，高影响力新闻
- **10**：行业级事件（重大并购、突破性模型、监管转向）

### 加分项（优先信号）

- AI Engineering 工具、框架、开发者体验
- 基础模型发布与 benchmark
- 大额融资（$50M+）或并购
- 有广泛行业影响的政策/监管
- 大厂的开源发布
- 关键人物相关新闻 +1~2 分（Sam Altman、Andrej Karpathy、Dario Amodei、Jensen Huang、Harrison Chase 等）

### 减分项（噪声信号）

- 小的产品功能更新
- 观点文/评论文章
- 翻炒旧闻
- 影响力有限的地方性新闻

### 输出门槛

只保留 **6 分以上** 的条目；同类别内按分数降序排列。
HN 信号：**50+ points** 视为社区验证的信号。

---

## 2. GitHub: daily-ai-news SKILL.md

来源: <https://github.com/YYH211/Claude-meta-skill/blob/main/daily-ai-news/SKILL.md>

### 四阶段工作流

```
Phase 1: 信息采集（多站点 + 按日期过滤的搜索）
Phase 2: 内容过滤
Phase 3: 分类（5 类：重大发布/研究/产业/工具应用/政策伦理）
Phase 4: 输出格式化
```

### Keep / Remove 清单（本项目剔除清单的直接来源）

**保留**：
- 最近 24-48 小时的新闻
- 重大发布（产品上线、模型发布、研究突破）
- 产业动态（融资、合作、监管、并购）
- 技术进展（新模型、新技术、benchmark）

**剔除**：
- 跨源重复的新闻（保留信息最完整的版本）
- 小更新或营销软文
- 超过 3 天的旧内容（除非特别重大）
- 非 AI 或弱相关内容

### 质量校验清单

- 链接全部有效可访问
- 分类间无重复故事
- 每条都有时间戳
- 摘要准确（非幻觉）
- 链接指向原始来源而非聚合站
- 来源多样化（不全来自一家）
- **炒作与干货平衡**（balance between hype and substance）

---

## 3. AI Expert: Always-on Briefing（newsletter 工程化）

来源: <https://aiexpert.ee/en/articles/always-on-briefing-newsletter>

- **Skip list 模式**：手工维护一组过滤器，"即使分数达标也不收录"——用于已知噪声源。
- **Kill switch（质量门槛）**：*"if fewer than 3 items score above 7, don't send a full briefing"*——
  分数不足时宁可不发，保住质量声誉。本项目取其阈值思想：筛选后不足 3 条则回退全量。

---

## 4. dailyn.cc: AI News Digest Prompt 公式

来源: <https://dailyn.cc/blog/ai-news-digest-prompts>

> I am [role]... Track [developments]. **Prioritize signals with practical consequence.**
> For every story, [add the context you need]. **Skip predictable noise and irrelevant coverage.**

最有价值的不是话题清单，而是**解释"后果/影响"**（explanation of consequence）——
选题编辑的核心判断是"这条新闻对读者意味着什么"。

---

## 5. GenAI Club: Daily AI News Brief（Python 实战）

来源: <https://genai.club/blog/building-a-daily-ai-news-brief-in-325-lines-of-python>

系统提示词要点：`concise tech news editor`；产出 5-7 个主题分区；
**去重**；**优先级：AI research, developer tools...**——按受众价值排定选题优先序。

---

## 在本项目中的应用映射

| 借鉴点 | 落地位置（video-news-filter.prompt.ts） |
|---|---|
| 1-10 评分 + 只留 7 分以上 | "先在心里给每条新闻打分，只保留 7 分及以上" |
| Keep/Remove 清单 | "选题偏好"五条 + "剔除"六条 |
| 跨源去重 | "多条新闻讲同一件事时，只保留信息最完整、分数最高的一条" |
| practical consequence | "站在开发者视角衡量价值：这条新闻对我意味着什么" |
| 受众定位（年轻 AI 爱好者） | 开头的观众画像段 |
| Kill switch | 代码层：筛选后不足 3 条回退全量（videoScript.service.ts） |
