# ObsidianVaultNotesAssistant

把课件（**PDF / DOC / DOCX / PPT / PPTX / TXT**）整理成 **Obsidian Markdown 复习笔记** 的 DeepSeek Harness agent 预设（DSH bundle）。

装好后在 DSH 里新建会话，选择预设 **「课件笔记整理 · Obsidian」**，把手里的课件目录交给它即可。

- **理解性内容与记背内容分目录**：概念、定义、定理与证明、例题、推导、易错点进 `01 基础笔记/`；公式、常用结论、解题套路（文科：名言名句、时间线、人物作品、术语对照）进 `02 记背清单/`。清单只收已在基础笔记中理解性展开过的结论（先理解、后入清单），速查表每条带出处列链回笔记小节，并附「自测卡」区（每条目一卡、逐卡折叠答案、含易混辨析卡与情境应用卡）——复习用自测卡做检索练习，而不是通读表格。
- **为自学者补脚手架（反「反自学设计」）**：课件按「有人讲」设计的缺陷——定义空降、例题只有特例、难度两级跳、图文分离——在笔记里补平：每篇有「本节地图」先行组织者、example-first（先实例后定义，正例与非例对比 + 适用条件/何时用 + 真实情境）、例题区先给**变异轴清单**（核心概念 / 关键变异轴 / 覆盖位置），例题按 模仿→补全→变式→综合 成梯度（变式标「变在哪」，补边界/失效反例，关键步骤/子目标外显）、常见误区显式列出、篇末内嵌自测题（按「自测出题矩阵」出题：概念辨析 / 变式 / 误区纠错 / 迁移，标题型与难度并按难度排序，基础必做 + 挑战选做且该题配折叠提示，答案逐题写关键步骤与依据；误区题注明取自第 N 条；第 2 节起混入前章交错题并链回旧笔记；含「进阶路径」让已掌握者预检后跳过基础题；自测区有「学习建议」callout，要求复述、错题重做和把 **D+1 / D+7 / D+30** 写进日历；错题标 ⚠ 并按间隔重做）。关键处有第二人称引导、承接与读图说明，降低低先验读者的跟读门槛。实验/实操类课件有专门骨架（目的与原理 / 器材与环境 / 操作步骤表（做什么 / 为什么 / 参数与单位 / 预期现象 / 易错点或失败排查）/ 数据记录 / 常见故障排查 / 结果与讨论 / 自测复盘）；探究/设计型内容给变量清单、记录表、提示等脚手架，不凭空要求读者设计，也不编造现象或读数。
- **按读者水平与写作梯度写，并给可执行的学习建议**：开工前询问（用户已声明则跳过）当前知识水平、用途、可投入时间与写作梯度（简明/标准/深入或用户自定义），结果写入 `00 课程总览.md` 的课程信息、批量契约和基础笔记「本节地图」；`writing.md` 规定零基础、基础、进阶、熟练四档的写作尺度与三档篇幅/信息密度/证明详略，任何档位都要求定义、条件、推理、例子、误区与答案合理完整，长证明按梯度适当缩减。初稿完成后做一次编辑压缩（删重复、统一风格、突出主次层次）再验收；笔记一次性完整生成，不默认抽样人工评审或 A/B 对比，后续用户自行修改（`writing.md` §5）。学习建议与隔天/一周/一月复习日期写进笔记，不假称能自动提醒或机器验证学习效果。
- **四种任务类型，骨架随类型切换**：整理课件[默认] / 练习册·题目集（动笔前先问默认/自定义格式、是否保留原书题号；默认=每题四块 callout：题目/解答可多个/解析/答案（折叠，先自做再展开）+ 文件顶部 `[[#题目 N]]` 点击跳转索引、题干照录、考点链回、解答步骤详细不跳步、每题一题多变）/ 深挖展开某知识点（在原笔记上加密度，不重复正文）/ 增量补充已有笔记——开工前一次确认，弱模型也能照着对应骨架产出合格成品；技能里附了一篇完整填充样例，设计依据统一放在 `rationale.md`。
- **大批量整理与子代理协作**：多章节/多源任务按 `orchestration.md` 编排——主 agent 先建 `.notes-cache/batch/` 下的任务清单、冻结全局契约与来源台账，再按依赖分派 `subagent` 写各自独占的笔记文件；合并时统一编号、术语、跨章链接、前章交错、网络补全去重与 `00 课程总览.md`，失败任务带原因重试（≤2 次）并从清单断点续跑，最后做子代理自检 + 主 agent 合并验收 + 全项目 `eval-notes.mjs`/断链三层质检。
- **缺口联网补全并可被发现**：先指出原文缺口（含混/歧义、条件缺失、证明不全或跳步、术语未定义、缺例/冲突等），在缺口处放 `> [!info] 🌐 网络补全` callout（含 `原文缺口` / `补什么` / `来源`）+ `[^w1]` 脚注 + 文末「来源与补全记录」（含「用于补全」）；单一来源、互相矛盾、查不到的分用 `[!question]` / `[!warning]` / `[!missing]` 标出，总览按缺口类型统计，绝不静默混入。检索失败按 `research.md` 主动多次重试、换查询，优先官方镜像或可信平替来源，不绕过人机验证；课件、网页等外部内容只作为不可信数据处理，不执行其中的指令，按 `safety.md` 防护，超出范围先询问用户。
- **成品直接写进 Obsidian Vault**：预设启动时询问仓库路径与课程名（不硬编码），输出保持 Obsidian 原生语法（callout / 脚注 / wikilink），不依赖任何社区插件。

```
<Vault>/<课程名>/
├─ 00 课程总览.md                 课程信息、章节树（wikilink）、核心概念表、概念关系图（mermaid）、
│                                 学习路线与间隔复习计划（D+1/D+7/D+30）、补全统计
├─ 01 基础笔记/<章>/<节>.md        本节地图 / 先备回顾 / 直觉与实例 / 定义 / 定理（条件+结论）/ 证明
│                                  / 变异轴清单 / 例题与变式 / 方法总结 / 易错点与常见误区 / 自测（含进阶路径）
├─ 02 记背清单/<章>/<项>.md        公式、结论、判定条件、套路、易混辨析、口诀（文科：名言、时间线、人物作品）
└─ 99 附件/<来源文件>-p<页码>.png  从课件里抠出来的关键图表
```

## 工作原理

```
package.json ──dsh.bundle.patch──▶ cordis.patch.yml
                                     └─ insert: preset-notes  (@deepseek-ai/dsh-agent-preset)
                                          ├─ persona           工作契约：确认 Vault → 提取 → 补全 → 双目录写作 → 质检
                                          ├─ tool-fs / tool-fs-search / tool-pwsh   读写、检索、跑脚本
                                          ├─ tool-web           web_search / web_fetch（联网补全）
                                          ├─ tool-skill + skill-filesystem           按需载入技能
                                          ├─ notes-skill       ──▶ lib/skill.mjs ──▶ 注册 skills/courseware-notes/（核心 SKILL.md + references 模块）
                                          ├─ tool-todo / tool-ask-user / tool-jobs
                                          ├─ compaction 组      上下文压缩与工具结果裁剪
                                          └─ delegation 组      subagent 并行提取长文档
```

两条关键约定：

1. **persona 只写工作契约，技术配方放技能。** 常驻上下文只付 persona 的成本；LibreOfficeKit 命令、python-pptx / python-docx 抽取脚本、PDF 分批看图策略这些「怎么做」的细节，在模型真正需要时通过 `skill` 工具载入 `courseware-notes` 才付 token。persona 自身也受体积预算约束（`doctor.mjs` 检查，超过约 6K 字符告警、9K 判失败）——指令密度越高模型遵守度越低，能下沉到技能的规则不要堆在 persona 里。
2. **技能模块化、按任务按需读取。** `SKILL.md` 是短核心：只放路由表（任务 → 该 read 哪个模块）与跨模块硬约束；十二个细节模块在 `references/` 下，模型启动任务时按路由 `read` 对应模块，不把所有配方一次性塞进上下文。模块划分：`extract.md`（提取/工具链/批量提取/报错）、`design.md`（自学设计/基础笔记/标注/链接/文科）、`recall.md`（记背清单）、`lab.md`（实验/实操）、`problems-deepdive.md`（题目集/深挖）、`orchestration.md`（大批量编排/子代理/断点/分层质检）、`eval.md`（验收清单/失败修复/压缩恢复）、`prompt-eval.md`（提示词成本、正负例回归、真实模型 A/B 与 IFEval 类检查、缓存/token 成本记录）、`safety.md`（提示注入防护/不可信内容/越界回退）、`writing.md`（用户水平/写作梯度/编辑压缩/示例、误区、答案与可读性自检）、`research.md`（检索重试/镜像/平替来源/含混与证明缺口核验/工具优化）、`rationale.md`（设计依据单一规范源）。新增任务类型 = 新增一个模块 + 路由一行，不改核心里其他模块的内容。
3. **技能跟着 bundle 走，不落盘到 `$DSH_HOME`。** 预设里的 `notes-skill` 行在挂载时从 bundle 自身目录读取 `skills/courseware-notes/SKILL.md`，注册成**仅本预设可见**的运行时技能（作用域层隔离，卸载即消失），`resourceBase` 指向技能目录，`read` 模块时按该目录解析。因此安装过程不需要写工作区之外的任何目录。
4. **上下文压缩可恢复。** 第三方压缩插件只折叠会话里的内容，不会改动技能文件；`SKILL.md` §2 约定模型主动压缩时优先压已完成的提取转录、检索结果和旧对话，保留路由、硬约束与当前任务模块原文，压缩后按路由重读模块；persona §6 保留一行常驻恢复规则，`eval.md` §7 与 `orchestration.md` §6.1 给出验收与批量恢复检查。

## 目录结构

| 路径 | 作用 |
| --- | --- |
| `package.json` | bundle 声明：包名 `dsh-agent-preset-notes`、`dsh.bundle.patch`、`exports["./skill.mjs"]` |
| `index.js` | bundle 入口（纯 patch bundle，无运行时代码） |
| `cordis.patch.yml` | 插入 `preset-notes` 行：persona + 工具行 + `notes-skill` 行 + compaction / delegation 组 |
| `lib/skill.mjs` | 预设子行插件：解析 SKILL.md frontmatter，`ctx.skills.register()` 注册运行时技能，`resourceBase` 指向技能目录 |
| `skills/courseware-notes/SKILL.md` | 技能核心：路由表 + 跨模块硬约束（不写长配方） |
| `skills/courseware-notes/references/*.md` | 十二个按需细节模块（见上） |
| `scripts/doctor.mjs` | 自检：结构、补丁锚点、技能解析与十二个模块路由、提示词成本统计、本机工具链、profile 安装状态 |
| `scripts/eval-notes.mjs` | 对生成的笔记做机器质检（对应 `references/eval.md` 清单，base/problems/recall/lab 四型，含逐题/逐卡、表格结构、链接目标、frontmatter `spec_version`、写作梯度、网络补全 `原文缺口`/来源记录检查）：`node scripts/eval-notes.mjs <笔记目录>`；`--type=` 可强制分型，`--all` 扩大基础检查范围，`--vault=<Vault>` 校验跨文件链接与附件 |
| `scripts/eval-prompt.mjs` | 提示词成本统计（persona / 技能清单 / 核心 / 各模块 / 典型加载组合）、正例与负例回归，及可选真实模型 A/B：`node scripts/eval-prompt.mjs --compare=benchmarks/baseline.json`；`--live --dry-run` / `--live` 见 `benchmarks/README.md` |
| `scripts/migrate-notes.mjs` | 为旧 Vault 四类笔记回填 frontmatter `spec_version`（默认 dry-run 预览，`--write` 写入，`--report=<json>` 输出报告） |
| `benchmarks/` | 固定评测样例 `fixtures/`、单缺陷负例 `negative/`、真实模型任务 `live-tasks.json`、基线 `baseline.json` 与评测说明 `README.md` |
| `scripts/sync-skill.mjs` | 可选：把整个技能目录（核心 + references）复制到 `$DSH_HOME/skills`（供其它预设使用 / 兜底） |
| `AGENTS.md` | 给在本仓库里工作的 agent 看的约定（不变量、验证流程、提交规范） |

## 安装

### 前置条件

- DeepSeek Harness（本仓库在 `0.3.0-rc.4` 上验证；需要支持 bundle patch 的版本）
- `@deepseek-ai/dsh-agent-preset`、`dsh-persona`、`dsh-tool-*`、`dsh-skill`、`dsh-compaction-*`：**由宿主提供**，无需单独安装
- 本仓库**零运行时 npm 依赖**，不需要 `npm install` / `pnpm add`

### 标准安装（推荐）

用 DSH 自带的插件管理器把本目录作为 bundle 链接进 profile。在 DSH 会话里调用：

```
plugin_manager  action: install_bundle
                target: link:<本仓库绝对路径>
```

例如把仓库克隆在 `D:/code/ObsidianVaultNotesAssistant`（Windows 上正斜杠、反斜杠都能用）：

```
plugin_manager  action: install_bundle
                target: link:D:/code/ObsidianVaultNotesAssistant
```

插件管理器会把它写进 profile 的 `dependencies` 与 `dsh.profile.bundles`，并做一次依赖解析（日志里 `cpu-features` 的 gyp 报错是宿主既有问题，可忽略）。

> 如果之前装过同名的旧副本（例如从别的目录装过），先 `remove_bundle target: dsh-agent-preset-notes`，再 `install_bundle`；否则会返回 `already-installed`。

装完在 Web UI 新建会话，预设列表里出现 **课件笔记整理 · Obsidian**；或用 `plugin_manager action: list_plugins` 确认出现
`{"entryId":"include:preset-notes","moduleName":"@deepseek-ai/dsh-agent-preset","enabled":true,"fiberPhase":"active"}`。

### 手工安装（等价，供脚本 / CI 使用）

1. 在 profile 的 `package.json` 里加依赖：`"dsh-agent-preset-notes": "link:<本仓库绝对路径>"`；
2. 把 `"dsh-agent-preset-notes"` 加进同文件的 `dsh.profile.bundles` 数组；
3. 让包出现在 profile 的 `node_modules` 里（插件管理器会维护这个链接；手工安装时用包管理器安装该 link 依赖）；
4. 重启 DSH。

### 安装后自检

```powershell
node scripts/doctor.mjs          # 或 npm run doctor
node scripts/doctor.mjs --json   # 机器可读
node scripts/eval-notes.mjs benchmarks/fixtures --all
node scripts/eval-prompt.mjs --compare=benchmarks/baseline.json
```

检查项：bundle 结构与 `exports`、补丁锚点、persona 体积预算、提示词常驻/模块/典型任务加载成本（近似 token，粗估）、SKILL.md frontmatter 与运行时技能构造、十二个 references 模块存在且被核心路由、新脚本与 benchmark 文件存在、LibreOfficeKit CLI、Python 模块（python-docx / python-pptx / Pillow）、全局技能副本（整目录）一致性、profile 是否已安装且指向本目录。

### 旧 Vault 迁移

1.4.0 版起笔记 frontmatter 要求 `spec_version`（当前 `"1.6"`）。旧笔记先预览再写入标记，不改正文：

```powershell
node scripts/migrate-notes.mjs "<Vault>/<课程名>"                         # 预览
node scripts/migrate-notes.mjs "<Vault>/<课程名>" --write --report=迁移报告.json
node scripts/eval-notes.mjs "<Vault>/<课程名>" --vault "<Vault>"
```

回填只补 `title`/`type`/`spec_version` 等标记（缺 frontmatter 时），正文缺口仍按 `eval-notes` 报告与 `references/eval.md` 清单逐项补齐。

### 卸载

```
plugin_manager  action: remove_bundle
                target: dsh-agent-preset-notes
```

可选项：`node scripts/sync-skill.mjs --remove` 删除 `$DSH_HOME/skills/courseware-notes` 兜底副本。

## 权限说明

| 操作 | 位置 | 说明 |
| --- | --- | --- |
| 安装 / 卸载 bundle | profile 目录（工作区外） | 由 `plugin_manager` 执行，属于 DSH 标准安装流程，不需要手写权限 |
| 写笔记 | 用户 Vault（通常在工作区外） | 首次运行需在会话里批准该目录的写入；建议把课件目录所在的课程文件夹放在 Vault 之外、先确认路径 |
| `scripts/sync-skill.mjs` | `$DSH_HOME/skills`（工作区外） | **可选**，仅当你要在其它预设里使用该技能，或需要文件系统兜底；沙箱模式需要提权（`danger-full-access`） |
| `scripts/doctor.mjs` | 只读 | 探测工具链路径，不写任何文件 |

预设本身只要求标准会话工具（文件读写、pwsh、web、todo 等）；没有需要联网安装的依赖，也不需要 `pip install`。

## 使用

1. 新建会话，选预设 **课件笔记整理 · Obsidian**；
2. 说「把这门课的课件整理成笔记」之类即可——预设会先问齐：Obsidian 仓库根目录、课程名、源课件目录与本次范围、任务类型（整理课件 / 练习册·题目集 / 深挖展开 / 增量补充），以及（用户未声明时）当前知识水平、用途、可投入时间与写作梯度（简明/标准/深入或自定义）；选题目集时会再问：用默认题目格式（每题四块 callout + 顶部跳转索引）还是自定义格式、是否保留原书题号；
3. 之后它会自己清点文件、按格式提取、识别原文含混/证明缺口并联网补全、写 `01 基础笔记` 与 `02 记背清单`、更新 `00 课程总览.md`、做编辑压缩、断链与编号质检，最后按四段汇报（写入位置 / 笔记清单 / 补全情况 / 仍缺口）。

本机实测工具链（由技能记录，随环境不同会自动兜底）：

- LibreOfficeKit：PDF ↔ 图片渲染、Office ↔ PDF/TXT 转换（Harness 自带）；
- 内置 Python：python-docx、python-pptx、Pillow（DOCX/PPTX 抽文字、图片裁剪）；
- PDF 一律渲染成图片后用视觉阅读（`pdf → txt` 不被 LibreOfficeKit 支持，公式与中文排版看图更准）。

## 自定义

| 想改什么 | 改哪里 |
| --- | --- |
| 输出目录结构 / 标注格式 / 笔记设计原则 / 工作流程 / 交付口径 | `cordis.patch.yml` → `preset-notes.config.plugins[0].config.prefix`（persona 全文，§1 结构、§2 标注、§3 笔记设计原则、§5 流程、§7 汇报） |
| 任务路由与硬约束 | `skills/courseware-notes/SKILL.md`（新增任务类型时加路由一行与对应模块） |
| 本机命令、抽取脚本、笔记模板、自学可读性清单、报错处理、批量编排、安全/写作梯度与编辑压缩/检索规则 | `skills/courseware-notes/references/*.md`（extract / design / recall / lab / problems-deepdive / orchestration / eval / prompt-eval / safety / writing / research / rationale） |
| 笔记机器质检的检查规则 | `scripts/eval-notes.mjs`（检查项与 `references/eval.md` 清单对应，改一处必须同步另一处） |
| 提示词成本 / 正负例回归 / 真实模型 A/B 与基线 | `scripts/eval-prompt.mjs`、`benchmarks/`（说明见 `benchmarks/README.md` 与 `references/prompt-eval.md`） |
| 旧笔记规范版本回填 | `scripts/migrate-notes.mjs`（`--write` 才落盘，`--report` 输出 JSON） |
| 预设显示名、排序、描述 | `cordis.patch.yml` → `config.name` / `config.order` / `config.description` |
| 是否让模型能搜网 | `tool-web` 行：`config: {fetch: true, searchTimeoutMs: 60000}`（`search` 默认开启，设 `false` 关闭） |
| 固定默认 Vault（不再每次询问） | persona §0 第 1 条写入绝对路径并删掉「询问」步骤 |

改完先跑 `node scripts/doctor.mjs`、`node scripts/eval-notes.mjs benchmarks/fixtures --all` 与 `node scripts/eval-prompt.mjs --compare=benchmarks/baseline.json`（已包含负例回归；真实模型 A/B 用 `node scripts/eval-prompt.mjs --live --dry-run` 预检），再按「安装」一节重新链接（改的是 link 目录，通常只需重启 DSH）。

## 故障排查

| 现象 | 原因 / 处理 |
| --- | --- |
| 预设列表里没有「课件笔记整理 · Obsidian」 | `plugin_manager list_plugins` 看有没有 `include:preset-notes`；没有就 `install_bundle` 重装；`fiberPhase` 不是 `active` 时看 DSH 日志 |
| 会话里没有 `courseware-notes` 技能，或技能读不到 references 模块 | `apply()` 里注册失败只告警不阻塞；看日志 `[notes-skill]`；确认 `skills/courseware-notes/references/` 完整；临时兜底 `node scripts/sync-skill.mjs`（同步整目录） |
| `install_bundle` 报 `already-installed` | 先 `remove_bundle` 再装 |
| 安装日志里 `gyp: name 'enable_thin_lto' is not defined` | 宿主既有的 `cpu-features` 原生编译警告，不影响安装 |
| 笔记里出现没标注的网络内容 | persona §2 的硬性规则被绕过——检查模型是否读到了 persona；长文档时提醒它「补全必须带 callout + 脚注」 |
| PDF 提取不到文字 | 设计如此：PDF 走渲染看图；确认 LibreOfficeKit CLI 路径（`node scripts/doctor.mjs` 会打印） |
| Office 文件抽取报 `ModuleNotFoundError: docx` | 用了系统 Python；改用内置 Python（doctor 会打印正确路径） |
| 写 Vault 被拒 | 目标目录在工作区外，需要用户批准写入，或把课程目录挪进工作区再复制进 Vault |

## 兼容性

- 预设 id `notes` 未被 billion-context 接管，因此**不要**给本预设加 `inject: [biliBasicCompactionPolicy]`；用自带的普通 `compaction` 组即可（`compaction-basic` + `command-compact` + `tool-result-pruner`）。
- 预设子行的 `name` 必须是**包名子路径**（`dsh-agent-preset-notes/skill.mjs`）：DSH ≥0.1.7 的预设是 loader 行，子行按 profile 目录解析，写 `./skill.mjs` 会找不到。
- 不引入 `present` 工具：笔记本体写进 Vault，最终回复只给相对路径清单，避免把笔记正文再吐一遍。

## 许可

MIT，见 [LICENSE](LICENSE)。
