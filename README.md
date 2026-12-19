# ObsidianVaultNotesAssistant

把课件（**PDF / DOC / DOCX / PPT / PPTX / TXT**）整理成 **Obsidian Markdown 复习笔记** 的 DeepSeek Harness agent 预设（DSH bundle）。

装好后在 DSH 里新建会话，选择预设 **「课件笔记整理 · Obsidian」**，把手里的课件目录交给它即可。

- **理解性内容与记背内容分目录**：概念、定义、定理与证明、例题、推导、易错点进 `01 基础笔记/`；公式、常用结论、解题套路（文科：名言名句、时间线、人物作品、术语对照）进 `02 记背清单/`。清单只收已在基础笔记中理解性展开过的结论（先理解、后入清单），速查表每条带出处列链回笔记小节，并附「自测卡」区（问题→折叠答案，含易混辨析卡与情境应用卡）——复习用自测卡做检索练习，而不是通读表格。
- **为自学者补脚手架（反「反自学设计」）**：课件按「有人讲」设计的缺陷——定义空降、例题只有特例、难度两级跳、图文分离——在笔记里补平：每篇有「本节地图」先行组织者、example-first（先实例后定义）、例题按 模仿→补全→变式→综合 成梯度、常见误区显式列出、篇末内嵌自测题（按「自测出题矩阵」出题：概念辨析 / 变式 / 误区纠错 / 迁移，标题型与难度，基础必做 + 挑战选做，答案折叠并写关键步骤与依据；第 2 节起混入前章交错题，自测区注明错题标 ⚠、隔天重做）。实验/实操类课件有专门骨架：操作步骤表（做什么 / 为什么 / 参数 / 预期现象 / 易错点）+ 常见故障排查表。
- **四种任务类型，骨架随类型切换**：整理课件[默认] / 练习册·题目集（动笔前先问默认/自定义格式、是否保留原书题号；默认=每题四块 callout：题目/解答可多个/解析/答案（折叠，先自做再展开）+ 文件顶部 `[[#题目 N]]` 点击跳转索引、题干照录、考点链回、解答步骤详细不跳步、每题一题多变）/ 深挖展开某知识点（在原笔记上加密度，不重复正文）/ 增量补充已有笔记——开工前一次确认，弱模型也能照着对应骨架产出合格成品；技能里附了一篇完整填充样例与设计依据速查表。
- **缺口联网补全并标出来源**：不是课件里的内容一律加 `> [!info] 🌐 网络补全` callout + `[^w1]` 脚注 + 文末「来源与补全记录」；单一来源、互相矛盾、查不到的分用 `[!question]` / `[!warning]` / `[!missing]` 标出，绝不静默混入。
- **成品直接写进 Obsidian Vault**：预设启动时询问仓库路径与课程名（不硬编码），输出保持 Obsidian 原生语法（callout / 脚注 / wikilink），不依赖任何社区插件。

```
<Vault>/<课程名>/
├─ 00 课程总览.md                 课程信息、章节树（wikilink）、核心概念表、概念关系图（mermaid）、
│                                 学习路线与间隔复习建议、补全统计
├─ 01 基础笔记/<章>/<节>.md        本节地图 / 先备回顾 / 直觉与实例 / 定义 / 定理（条件+结论）/ 证明
│                                  / 例题与变式 / 方法总结 / 易错点与常见误区 / 自测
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
                                          ├─ notes-skill       ──▶ lib/skill.mjs ──▶ 注册 skills/courseware-notes/SKILL.md
                                          ├─ tool-todo / tool-ask-user / tool-jobs
                                          ├─ compaction 组      上下文压缩与工具结果裁剪
                                          └─ delegation 组      subagent 并行提取长文档
```

两条关键约定：

1. **persona 只写工作契约，技术配方放技能。** 常驻上下文只付 persona 的成本；LibreOfficeKit 命令、python-pptx / python-docx 抽取脚本、PDF 分批看图策略这些「怎么做」的细节，在模型真正需要时通过 `skill` 工具载入 `courseware-notes` 才付 token。persona 自身也受体积预算约束（`doctor.mjs` 检查，超过约 6K 字符告警、9K 判失败）——指令密度越高模型遵守度越低，能下沉到技能的规则不要堆在 persona 里。
2. **技能跟着 bundle 走，不落盘到 `$DSH_HOME`。** 预设里的 `notes-skill` 行在挂载时从 bundle 自身目录读取 `skills/courseware-notes/SKILL.md`，注册成**仅本预设可见**的运行时技能（作用域层隔离，卸载即消失）。因此安装过程不需要写工作区之外的任何目录。

## 目录结构

| 路径 | 作用 |
| --- | --- |
| `package.json` | bundle 声明：包名 `dsh-agent-preset-notes`、`dsh.bundle.patch`、`exports["./skill.mjs"]` |
| `index.js` | bundle 入口（纯 patch bundle，无运行时代码） |
| `cordis.patch.yml` | 插入 `preset-notes` 行：persona + 工具行 + `notes-skill` 行 + compaction / delegation 组 |
| `lib/skill.mjs` | 预设子行插件：解析 SKILL.md frontmatter，`ctx.skills.register()` 注册运行时技能 |
| `skills/courseware-notes/SKILL.md` | 技术配方：格式决策表、dsoffice 渲染/转换、抽取脚本、Obsidian 模板、断链校验、报错表 |
| `scripts/doctor.mjs` | 自检：结构、补丁锚点、技能解析、本机工具链、profile 安装状态 |
| `scripts/eval-notes.mjs` | 对生成的笔记做机器质检（对应 SKILL.md §7.7 清单，含 §7.2.1 自测出题矩阵检查；题目集自动切换 §7.9 检查项）：`node scripts/eval-notes.mjs <笔记目录>` |
| `scripts/sync-skill.mjs` | 可选：把技能复制到 `$DSH_HOME/skills`（供其它预设使用 / 兜底） |
| `AGENTS.md` | 给在本仓库里工作的 agent 看的约定（不变量、验证流程、提交规范） |

## 安装

### 前置条件

- DeepSeek Harness（本仓库在 `0.2.2-rc.1` 上验证；需要支持 bundle patch 的版本）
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
```

检查项：bundle 结构与 `exports`、补丁锚点、persona 体积预算、SKILL.md frontmatter 与运行时技能构造、LibreOfficeKit CLI、Python 模块（python-docx / python-pptx / Pillow）、全局技能副本一致性、profile 是否已安装且指向本目录。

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
2. 说「把这门课的课件整理成笔记」之类即可——预设会先问齐四件事：Obsidian 仓库根目录、课程名、源课件目录与本次范围、任务类型（整理课件 / 练习册·题目集 / 深挖展开 / 增量补充）；选题目集时会再问两件事：用默认题目格式（每题四块 callout + 顶部跳转索引）还是自定义格式、是否保留原书题号；
3. 之后它会自己清点文件、按格式提取、联网补全、写 `01 基础笔记` 与 `02 记背清单`、更新 `00 课程总览.md`、做断链与编号质检，最后按四段汇报（写入位置 / 笔记清单 / 补全情况 / 仍缺口）。

本机实测工具链（由技能记录，随环境不同会自动兜底）：

- LibreOfficeKit：PDF ↔ 图片渲染、Office ↔ PDF/TXT 转换（Harness 自带）；
- 内置 Python：python-docx、python-pptx、Pillow（DOCX/PPTX 抽文字、图片裁剪）；
- PDF 一律渲染成图片后用视觉阅读（`pdf → txt` 不被 LibreOfficeKit 支持，公式与中文排版看图更准）。

## 自定义

| 想改什么 | 改哪里 |
| --- | --- |
| 输出目录结构 / 标注格式 / 笔记设计原则 / 工作流程 / 交付口径 | `cordis.patch.yml` → `preset-notes.config.plugins[0].config.prefix`（persona 全文，§1 结构、§2 标注、§3 笔记设计原则、§5 流程、§7 汇报） |
| 本机命令、抽取脚本、Obsidian 笔记模板、自学可读性清单、报错处理 | `skills/courseware-notes/SKILL.md` |
| 笔记机器质检的检查规则 | `scripts/eval-notes.mjs`（检查项与 SKILL.md §7.7 清单一一对应，改一处必须同步另一处） |
| 预设显示名、排序、描述 | `cordis.patch.yml` → `config.name` / `config.order` / `config.description` |
| 是否让模型能搜网 | `tool-web` 行：`config: {fetch: true, searchTimeoutMs: 60000}`（`search` 默认开启，设 `false` 关闭） |
| 固定默认 Vault（不再每次询问） | persona §0 第 1 条写入绝对路径并删掉「询问」步骤 |

改完先跑 `node scripts/doctor.mjs`，再按「安装」一节重新链接（改的是 link 目录，通常只需重启 DSH）。

## 故障排查

| 现象 | 原因 / 处理 |
| --- | --- |
| 预设列表里没有「课件笔记整理 · Obsidian」 | `plugin_manager list_plugins` 看有没有 `include:preset-notes`；没有就 `install_bundle` 重装；`fiberPhase` 不是 `active` 时看 DSH 日志 |
| 会话里没有 `courseware-notes` 技能 | `apply()` 里注册失败只告警不阻塞；看日志 `[notes-skill]`；临时兜底 `node scripts/sync-skill.mjs` |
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
