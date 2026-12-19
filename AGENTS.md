# AGENTS.md

给在本仓库里工作的 agent 的约定。**先读这一页再动手**；它与 `README.md` 描述的是同一个项目，冲突时以本页的不变量为准。

## 这是什么

`dsh-agent-preset-notes` —— 一个 DeepSeek Harness **agent 预设 bundle**：把课件（PDF/DOC/DOCX/PPT/PPTX/TXT）整理成 Obsidian Markdown 复习笔记，理解性内容与记背内容分目录存放，课件缺口联网补全并逐条标注来源。

不是库、不是 CLI 工具、不是 Web 应用。产物是**一条预设行 + 一份技能文档**，装载进 DSH profile 后由一个 LLM agent 在会话里执行。

## 架构（三件事必须分清）

1. **persona**（`cordis.patch.yml` → `plugins[0].config.prefix`）：常驻工作契约。只写「做什么、按什么规矩输出」，不写命令细节。它会在**每次请求**里付费，所以任何能挪进技能的内容都应该挪。
2. **skill**（`skills/courseware-notes/SKILL.md`）：按需载入的技术配方（本机路径、命令、脚本、模板、报错表）。由 `lib/skill.mjs` 在预设挂载时注册为**本预设作用域**的运行时技能。
3. **bundle 声明**（`package.json`）：`dsh.bundle.patch` 指向补丁文件，`exports` 暴露 `./skill.mjs` 给预设子行按包名解析。

## 不变量（改动前先确认不会被破坏）

- 包名 `dsh-agent-preset-notes`（profile 依赖名、子行 specifier 前缀都依赖它）。
- 预设 `config.id: notes`、插入行 `id: preset-notes`（已装用户的会话设置按 id 关联）。
- 技能名 `courseware-notes`，且必须是 kebab-case；frontmatter 必须同时有 `name` 与 `description`。
- 预设内子行 `name` 一律写**包名子路径**（`dsh-agent-preset-notes/skill.mjs`）。写 `./skill.mjs` 会在 profile 目录里找，运行期直接失败。
- **零运行时依赖**：不新增 `dependencies`；宿主已提供 `@deepseek-ai/dsh-*`。确实需要新能力时先论证能否用宿主工具 + 技能配方实现。
- persona 不硬编码 Vault 绝对路径（用户要求每次运行询问）。
- 不给本预设加 `inject: [biliBasicCompactionPolicy]`（该服务只覆盖 standard/ptc/minimal/cordis）。
- 笔记标注规则只有一处事实来源：persona §2 与 `SKILL.md` §7.4 的示例必须一致；改一处必须同步另一处。
- 笔记设计原则同理：persona §3 与 `SKILL.md` §7.2 骨架、§7.7 可读性清单、§7.8 实操/实验骨架说的是同一套规则（本节地图 / example-first / 例题梯度含补全题 / 常见误区 / 内嵌自测含交错 / 削减无谓负担 / 程序性信息精确完整）；改一处必须同步另一处。
- 任务类型同理：persona §0/§1/§5 的 A/B/C/D 任务分型与 `SKILL.md` §7.9 题目集骨架、§7.10 深挖骨架、`scripts/eval-notes.mjs` 的 problems 检查项必须同步；改一处必须同步其余。
- 自测出题矩阵同理：persona §3.5、`SKILL.md` §7.2 / §7.2.1 / §7.3 / §7.7 / §7.10、`scripts/eval-notes.mjs` 的 base 检查项说的是同一套规则（每题 `【题型·难度】` 标签、2–4 题配额、误区题取自 `[!warning]`、第 2 节起 `（前章交错）`、难度分层与挑战折叠提示、答案关键步骤 + 依据、⚠ 隔天重做用法行）；改一处必须同步其余。
- `SKILL.md` §7.7 清单中可机器化的检查项与 `scripts/eval-notes.mjs` 的规则必须同步；改一处必须同步另一处。
- persona 是常驻提示词，每轮付费且有体积预算（doctor 检查：>6K 字符告警、>9K 判失败）。新规则优先考虑下沉到 `SKILL.md`；必须进 persona 时先精简旧规则，不为每个怪癖防御性堆叠。

## 文件职责

| 文件 | 职责 | 改动风险 |
| --- | --- | --- |
| `cordis.patch.yml` | 预设定义：persona、工具行、compaction/delegation 组 | 高：YAML 结构错一行整个 bundle 装载失败 |
| `lib/skill.mjs` | 读 SKILL.md → `ctx.skills.register()` | 中：注册失败只告警，但技能会缺失 |
| `skills/courseware-notes/SKILL.md` | 技术配方 | 低结构、高内容：错命令会导致提取失败 |
| `package.json` | bundle 声明与导出 | 高：`dsh.bundle.patch` / `exports` 写错 = 装不上或子行解析失败 |
| `scripts/doctor.mjs` | 自检 | 低 |
| `scripts/eval-notes.mjs` | 生成笔记的机器质检（对应 `SKILL.md` §7.7） | 低 |
| `scripts/sync-skill.mjs` | 可选全局副本 | 低（写工作区外，需提权） |
| `README.md` | 面向使用者 | 必须与真实安装方式同步 |

## 改动流程

1. 改之前先读相关文件（persona 很长，`SKILL.md` 也长，别凭记忆改）。
2. 改完跑自检：`node scripts/doctor.mjs`（应当 `失败 0`；警告要么消除，要么在提交信息里说明原因）。
3. 校验补丁 YAML 能被解析（含 `!!js` 自定义标签），例如：
   ```powershell
   node -e "const YAML=require(process.env.DSH_PROFILE_DIR + '/node_modules/yaml');const fs=require('fs');const d=YAML.parseDocument(fs.readFileSync('cordis.patch.yml','utf8'),{customTags:[{tag:'!!js',resolve:v=>String(v)}]});if(d.errors.length)throw d.errors[0];console.log('ok')"
   ```
   （`yaml` 是宿主 profile 里的依赖，不要把它写进本项目的 `dependencies`；`DSH_PROFILE_DIR` 由 Harness 注入，指向当前 profile 目录。）
4. 验证技能模块可加载、技能可构造：`node -e "import('./lib/skill.mjs').then(m=>console.log(m.loadSkill().name))"`。
5. 涉及装载行为的改动（补丁结构、子行、exports）要真实安装验证：`plugin_manager remove_bundle` → `install_bundle target=link:<本仓库绝对路径>` → `list_plugins` 里 `include:preset-notes` 的 `fiberPhase` 为 `active`。
6. 提交。一次提交只做一件事，提交信息用 Conventional Commits（`feat:` / `fix:` / `docs:` / `chore:` / `refactor:`），subject 用中文，body 写清「为什么改」以及验证方式。

## 验证清单（提交前）

- [ ] `node scripts/doctor.mjs` 退出码 0
- [ ] 补丁 YAML 可解析，`preset-notes` / `notes` / 预设显示名 / `notes-skill` 行都在
- [ ] 若改了 `SKILL.md`：frontmatter 三键齐全、正文非空、命令里的路径与本机一致
- [ ] 若改了 persona：与 `SKILL.md` 的标注规则、目录结构描述不冲突
- [ ] 若改了 `README.md` 的安装步骤：与 `plugin_manager` 的实际行为一致
- [ ] `git status` 里没有 `.notes-cache/`、临时渲染目录、`node_modules/`

## 环境注意（本机实测）

- Windows + PowerShell；DSH 的 `workspace-write` 沙箱只允许写工作区。写 `~/.dsh/**`（profile、`$DSH_HOME/skills`）需要 `danger-full-access` 提权。
- `app.asar` 里的文件可以用 `read` 工具读，但不能被 `pwsh` / `grep` / `glob` 当作普通路径访问；需要源码时读 `lib/index.js`（`lib/types/*.d.ts` 不随包发布）。
- 旧版本预设或 bundle 重新安装前必须 `remove_bundle`，否则 `already-installed`。
- 安装日志里的 `cpu-features` gyp 失败是宿主既有问题，与本次安装无关，不要"顺手修"。
- 不要 `pip install`、不要装系统级工具：所需能力都由宿主自带的 LibreOfficeKit 与内置 Python 提供；缺失时用兜底路径（见 `SKILL.md` §1 / §9）。

## 笔记内容约定（agent 运行时也必须遵守）

- 只在课件原文里出现的内容**不加标注**；任何网络补充都加 `> [!info] 🌐 网络补全` + 脚注 + 文末来源记录。
- 至少两个独立来源互相印证才写进正文；单一来源用 `> [!question] 单一来源`；矛盾用 `> [!warning] 存疑` 并列；查不到用 `> [!missing] 课件未覆盖`。
- 不编造页码、定理条件、答案、作者年代、访问日期。
- 公式用 LaTeX（行内 `$…$`、块级 `$$…$$`），不整页照搬课件，先理解再按自学设计原则重组。
- 每篇基础笔记遵循自学设计原则：开头「本节地图」、example-first（先实例后定义）、例题按 模仿→补全→变式→综合 成梯度、`[!warning]` 常见误区、篇末内嵌自测（按 `SKILL.md` §7.2.1 出题矩阵：每题 `【题型·难度】`、2–4 题含误区纠错与概念辨析/变式类、基础必做 + 挑战选做并提供折叠提示、第 2 节起混入前章交错题；自测区注明错题标 ⚠、隔天重做；答案折叠为默认收起的 callout（`> [!success]- 答案`，不用 HTML `<details>`）并写关键步骤与依据）；公式/图表与说明写在一处，复杂度由浅入深。
- 实验/实操类内容用 `SKILL.md` §7.8 骨架：每步写明做什么/为什么/参数/预期现象，步骤与图示同处，模糊量换算成可操作的量。
- 任务类型：A 整理课件（默认）/ B 练习册·题目集 / C 深挖展开某知识点 / D 增量补充；B 用 §7.9 骨架（动笔前必须问默认/自定义格式、是否保留原书题号；默认=每题四块 callout：题目/解答可多个/解析/答案 + 顶部 `[[#题目 N]]` 跳转索引，解答步骤详细不跳步、每步写明做什么+依据），C 用 §7.10（在原笔记上加密，不重复正文），题目不进 02 记背清单。
- 记背清单：只收已在基础笔记中理解性展开过的结论（先理解、后入清单）；速查表每条带出处列链回笔记小节；附「自测卡」区（问题→默认收起的 `> [!success]- 答案` callout）供检索练习；复习用自测卡而非通读表格。
- 目标文件已存在时先读再增量补充，用户手写段落原样保留。
