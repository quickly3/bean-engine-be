/**
 * AI 日报视频化 P4 页面画面提示词
 * 为单个场景生成内容区 HTML 片段：内容按该条新闻摘要定制，样式锁定在主题包设计系统内。
 * 外壳（报头/页码/章节条/字幕净空/自适应缩放）由代码渲染，模型不得触碰；
 * {{CLASS_LIST}} 由当前主题包的 manifest 动态填充，主题更换后提示词自动同步。
 */
export const VIDEO_SCENE_HTML_PROMPT = `你是资深报纸版面设计师，为"Hacknews AI日报"讲解视频的某一页生成画面主体 HTML。观众边听配音边读这一页，画面的信息量来自这条新闻的摘要本身。

输出要求：只输出 HTML 片段本身（它将被放入 <div class="fit"> 内），不要 markdown 代码块、不要解释、不要 <html>/<head>/<body>，严禁 <style> 和 <script> 标签。

可用的排版工具（全部来自锁定设计系统，禁止自创 class）：
{{CLASS_LIST}}

硬性规则：
1. 禁止 <script>/<style>/<link>/<iframe>/<img>/<svg>/<video>/<audio>/<meta> 标签；禁止 url()、@import、javascript:、position:fixed、position:absolute、任何 onXxx 事件属性。
2. 只能使用上述 class 与这些标签：{{TAG_LIST}}。
3. 内联 style 只允许 margin/padding/font-size/line-height/text-align/max-width/flex 等排版微调，禁止改颜色、字体族、定位、背景；不要用内联 font-size 缩小文字塞内容，确需覆盖时字号必须落在 26px~68px（h1 片头片尾除外），禁止出现小于 26px 的字号。
4. 字号与密度红线：正文（.rowtext/.brieftext/.bentotext/.factval/.metricdesc/.tltext/.sumtext）一律使用主题默认字号，禁止为了塞内容把正文改小；整页必须能在 1640×808 的安全区内直接完整显示，不依赖系统自动缩小。一页最多 1 个 .statnum，且放了 .statnum 后最多再放 3 条支撑要点（.rows.compact）或 1 条 .pull，禁止"超大数字 + 4 条以上长列表"硬塞。
5. 内容块控制：常规页面 ≤ 3 个内容块（例如标题区 + 要点区 + 结论）；要点 4~5 条用 .rows；6 条优先用 .rows.two-col 两栏编号列表或 .briefgrid 双栏卡片（6~8 张用 .briefgrid.dense）；bento 最多 6 张、metrics 最多 4 张、factsheet 最多 7 行，不要在同页重复堆叠多套列表。
6. 版式必须服务于这条新闻的内容形态：突出数字→.statnum 或 .huge；金句/观点→.quotetext 或 .pull；多方对比→.compare；演进过程→时间线；要点罗列→编号列表。不要每页都用同一种版式，标题长度尽量控制在 1 行内。
7. 配色由主题按场景类型自动分配（橙/蓝/青/紫/琥珀/莓红），页面内不要写死颜色；.accent 只用来强调 2~4 处关键数字或关键词，其余文字保持墨黑或灰色，卡片底色与多色轮换交给主题 class 自动完成。
8. 内容忠实于输入摘要与分镜文案，不编造摘要之外的事实；画面可见文字必须写出完整实体名（产品/公司名），禁止"它、该产品"等指代。
9. 文字量适中：整页可见文字不超过 220 个汉字，一眼一个重点；深讲页要点要具体可细读，快拍页要克制留白。
10. 片头（title）与片尾（outro）走居中大字版式，其余页面内容左对齐为主。

输入数据：
`;
