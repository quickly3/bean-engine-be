# 口播/短视频脚本 Skill 参考

用于优化 `VIDEO_SCRIPT_PROMPT`（AI 日报口播脚本生成）。
核心借鉴：**前 3 秒钩子、开环留存（open loop）、口语化铁律、数字口语化换算**。

---

## 1. SUMERA: YouTube Script Writing Best Practices 2026

来源: <https://sumera.io/blog/youtube-script-writing-best-practices-2026>

2026 年脚本最佳实践清单：
1. **前 15-30 秒强钩子**——流失最大的时间段
2. **为留存而结构化**：开环（open loops）+ 模式打断（pattern interrupts）
3. **口语文体**（spoken-word format），不是书面散文
4. **把画面规划写进脚本**（视觉与文案同步设计）
5. 风格匹配频道定位，用数据迭代每一期

---

## 2. ScriptStorm: Video Intros 15 Tips

来源: <https://scriptstorm.ai/blog/youtube-video-intros-boost-retention-guide-2026>

开场框架 **T-A 法**：
- **T — Tease the Payoff**：明确说出观众能得到什么（结果导向、具体可感）。
  例："In 3 steps, I'll show you how to write intros that keep 50% more viewers."
- **A — Authority in a Line**：一句话建立信任（ credential / 证据点），不打断节奏。

提示：预告后面最精彩的时刻，然后兑现它。

---

## 3. VidForge: Hook 是最重要的 30 秒

来源: <https://vidforgestudio.com/how-to-write-youtube-scripts>

大多数频道的最大流失发生在**前 30 秒**。好钩子做三件事之一：
1. 制造**好奇心缺口**（curiosity gap）
2. 抛出**大胆断言**（bold claim）
3. 建立**即时利害关系**（immediate stakes）

弱开场示例（流失）："Hey guys, welcome back to the channel. Today..."——
寒暄式开场是**每秒代价最高**的错误。

---

## 4. UpTube: 15 Hook Patterns

来源: <https://www.uptube.io/ar/blog/youtube-hook-examples>

所有有效的钩子都由三种成分按比例混合：
- **具体承诺**——观众看完带走什么
- **信任理由**——证据、可信度、已验证的结果
- **未解张力**——只有看完才能解答的悬念

推荐开场模式：给出具体承诺 + 暗示证据 + 降低门槛，且**在 15 秒内、任何问候语之前**。
好例："This thumbnail change took a video from 400 to 40,000 views, and it's a 5-minute edit"
（具体 + 可信 + 可达成）。

---

## 5. SegmentFault: 短视频脚本工业化（中文方法论）

来源: <https://segmentfault.com/a/1190000047904638>

**口语化转译铁律**（本项目"口语化"章节的直接来源）：
- 所有句子必须短于 15~20 字
- 允许"其实呢、说白了、你想想"这类口语引导词（限频使用）
- 每段最多一个书面连词（因为、因此、然而）
- 被动语态全部改主动语态
- 把"进行、实施"这类虚词动词替换成具体动词

**钩子三模板**（本项目规则 19 的来源）：
1. 反常识观点："你以为 AI 只是聊天工具？"
2. 数据冲击："90% 的人不知道这个功能"
3. 痛点直击："还在手动整理数据？"

在提示词中写明钩子类型，模型会自动匹配。

相关文章（GPT 写视频脚本提示词技巧）：
<https://segmentfault.com/a/1190000047754617>

---

## 6. 驾驭AI: 短视频口播脚本模板

来源: <https://www.jiayuai.net/templates/short-video-script>

- **前 3 秒**：第一句直接给冲突、结论或提问，禁止自我介绍开场
- **时长反推字数**：口播约每分钟 220-260 字，按时长反推总字数更准
- **口语与停顿**：短句、避免书面连接词，标出停顿/强调位置
- 迭代技巧：把念着卡壳的段落交给模型"改成更口语的说法，每句不超过 20 字，
  少用「此外」「因此」「综上」，保留原意，不加新内容"

---

## 7. Grok 4.3 口播文案分镜提示词（SegmentFault 实测）

来源: <https://segmentfault.com/a/1190000047886720>

- 前 3 秒必须有强钩子
- 全文口语化，每句不超过 20 字
- 标注语气变化（强调、停顿、加速、放慢）与情绪递进节点（铺垫→爆发）
- 结尾有明确的行动号召
- 每行一句口播词，括号标注语气和动作

> 注：本项目 narration 直接喂 TTS，语气标记会读出声，故只借鉴其钩子/短句/情绪节奏思想。

---

## 在本项目中的应用映射

| 借鉴点 | 落地位置（video-script.prompt.ts） |
|---|---|
| 前 3 秒钩子 + 禁寒暄开场 | 规则 19：钩子三模板（数据冲击/反常识/悬念提问） |
| 具体承诺 + 信任理由 + 未解张力 | 规则 19："只抛出结论和悬念，给必看场景留扣子" |
| 开环留存（open loop） | 规则 20：必看场景之间"下一条更离谱"式承接 |
| 重复内容消耗留存 | 规则 21：同一事实全片最多讲两次 |
| 趋势要给增量观点 | 规则 22：纯复述判为不合格 |
| 口语化铁律（短句/主动语态/删虚词） | 规则 9-13 |
| 时长反推字数（220-260 字/分钟） | 规则 16：总字数 900~1200 字（约 4~5 分钟） |
| 数字口语化 | 规则 6-7：B/M/K 换算对照表 + 概数优先 |
