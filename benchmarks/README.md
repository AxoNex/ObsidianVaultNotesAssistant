# 提示词评测与基线

本目录给“改 persona / SKILL / references 到底值不值”提供可复核的回归入口。两类评测分开看：

1. **机器回归**：`scripts/eval-prompt.mjs` 对 `fixtures/` 下固定正例运行 `scripts/eval-notes.mjs`、对 `negative/` 下 21 个单缺陷负例验证“必须失败且命中 expect”，并统计提示词体积（字符与近似 token）。它只能防漏项、防止规则被弱化、防止成本暴涨，不能替代首次写作时的语义自检与编辑压缩。
2. **真实模型 A/B（可选，仅用于提示词改动评估）**：`node scripts/eval-prompt.mjs --live --dry-run` 预检任务与检查项；配置 `DSH_EVAL_API_KEY`/`DSH_EVAL_MODEL` 后 `--live` 用 OpenAI-compatible `/chat/completions` 跑当前版本与 `--baseline-root` 旧检出，做 IFEval 类确定性检查，并记录 usage、缓存命中率、token 与估算费用、延迟。结果可用 `--out=<json>` 保存。它不是笔记生成的默认流程——笔记假设一次性完整生成，靠 `writing.md` §4–§5 在首次写作与编辑压缩时自检，用户后续主动提出修改时再复核。

## 固定样例

`fixtures/` 是四类产物的最小合格样例，路径与标签和真实笔记约定一致：

- `01 基础笔记/2.1 导数几何意义.md`（base：变异轴清单、进阶路径、D+1/D+7/D+30、逐题答案）
- `02 记背清单/第02章 记背.md`（recall：逐卡折叠答案、易混辨析卡、情境应用卡）
- `03 题目集/第02章 题目集.md`（problems：四块 callout、索引跳转）
- `04 实验/2.1 实验.md`（lab：操作步骤表、故障排查、合法自测标签）

样例必须持续全部通过：

```powershell
node scripts/eval-notes.mjs benchmarks/fixtures --all
node scripts/eval-prompt.mjs --compare=benchmarks/baseline.json
```

修改规则时，如果新检查项让样例失败，优先补样例里真实的缺失内容（而不是删检查）——除非你确实在改评分口径，那就同时更新样例、规则模块和 `baseline.json`。

## 单缺陷负例（`negative/`）

`manifest.json` 列出 21 个用例与期望失败信息：缺 `spec_version` 或版本不一致、非法自测标签、表格缺分隔行（base/problems）、`2.2` 交错题缺失、错链接、自测答案缺失、自测过多/过少、缺学习建议、误区题无来源、脚注不配对、overview 缺读者水平/写作梯度、recall 少卡/缺少条目卡/卡片未打乱、lab 非法标签/题量不足、基础笔记缺写作梯度、网络补全缺 `原文缺口` 等。每例只制造一个缺陷，确保对应的 `eval-notes` 检查没有被弱化；`eval-prompt` 自动执行这些负例并纳入退出码。

## 真实模型任务集（`live-tasks.json`）

默认 3 个 IFEval 类任务（`selftest-section`、`json-plan`、`concise-explain`），每个任务声明 `modules` 与确定性 `checks`；可用 `--tasks=<json>` 使用自定义任务集。任务缺 `checks` 或未知 `type` 会直接报错。

## 当前基线（1.1.0）

`baseline.json` 记录 1.1.0（提交 `63f0a53`）的提示词成本，作为 1.2.0 及后续改动的对比基准：

| 面 | 字符 | 近似 token |
| --- | ---: | ---: |
| persona | 5089 | 3515 |
| 技能清单 frontmatter | 345 | ~ |
| SKILL 正文 | 3114 | 1848 |
| 常驻合计（persona + frontmatter） | 5434 | 3729 |
| 典型任务：A 整理课件 | 32780 | 18239 |
| 典型任务：B 题目集 | 17634 | 11265 |
| 典型任务：改提示词/评测（1.4.0 新增） | — | — |
| 典型任务：大批量编排 | 21705 | 13593 |

近似 token = 中文（含汉字）按 1 字 ≈ 1 token、其余按 4 字符 ≈ 1 token，只适合在同一口径下比较增减，不等于真实计费。

运行 `node scripts/eval-prompt.mjs --json` 会输出当前版本同样的字段、正例/负例通过率；`--root=<目录>` 可量另一个检出目录，`--no-bench` 只量成本，`--version=<标签>` 覆盖版本显示。`benchmarks/baseline.json` 的 `prompt` 字段由该命令生成；升级基线前先确认新版本通过全部机器检查并记录验证结论。1.4.0 起典型任务还包含“改提示词/评测”（eval + prompt-eval）；1.5.0 增加 safety/writing/research 三个按需模块；1.6.0 增加写作梯度、编辑压缩与网络补全可发现性规则，其余模块字符数以 `--json` 当前输出为准。
