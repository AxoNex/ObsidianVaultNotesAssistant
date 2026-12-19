# 提示词评测与成本回归（prompt-eval）

**什么时候读**：改动 persona、`SKILL.md` 或 `references/*.md` 之后；要判断一次规则修改是否值得其常驻/按需 token 成本，或排查机器检查规则是否被弱化时。笔记内容验收仍读 `eval.md`。

## 1 离线成本统计（零 API）

```powershell
node scripts/eval-prompt.mjs
node scripts/eval-prompt.mjs --json
node scripts/eval-prompt.mjs --compare=benchmarks/baseline.json
node scripts/eval-prompt.mjs --root=<另一个检出目录> --no-bench --json
```

- 输出 persona、技能清单 frontmatter、SKILL 正文、各 references 模块的字符数与近似 token（近似 token = 中文字符数 + 其余字符数 / 4，仅用于比较）。
- 输出典型任务组合（A 整理课件 / B 题目集 / 改提示词·评测 / 大批量编排）的加载总成本，以及与 `benchmarks/baseline.json` 的常驻部分差异。
- 只改文档而未跑 `doctor`、正例样例与负例回归，不算完成修改。

## 2 正例与负例回归（防检查规则弱化）

`eval-prompt.mjs` 默认运行两类回归：

1. **正例**：`benchmarks/fixtures/` 下四类笔记必须全部通过 `scripts/eval-notes.mjs --all`。
2. **负例**：`benchmarks/negative/manifest.json` 列出的单缺陷笔记必须失败，且失败项包含声明的 `expect` 子串；若某个负例意外通过，脚本以非零退出，说明对应机器检查被弱化或删除。

新增检查项时，同时增加一个“只违反该项”的负例并登记到 manifest；修改检查名称时同步 manifest 的 `expect`。

## 3 真实模型 A/B（可选、需 API）

离线统计不能证明模型真的更遵守规则。真实模型评测只在需要验证行为变化时运行：

```powershell
# 只检查任务配置、系统提示词拼装和字符成本，不发网络请求
node scripts/eval-prompt.mjs --live --dry-run

# 当前检出 vs 基线检出，同一任务集、同一模型、同一采样参数
$env:DSH_EVAL_API_KEY="<key>"
$env:DSH_EVAL_MODEL="<model>"
node scripts/eval-prompt.mjs --live --tasks=benchmarks/live-tasks.json `
  --baseline-root=<旧版本检出目录> --out=benchmarks/live-result.json
```

- 环境变量：`DSH_EVAL_API_KEY`（或 `OPENAI_API_KEY`）、`DSH_EVAL_MODEL`；可选 `DSH_EVAL_BASE_URL`（OpenAI-compatible `/chat/completions`，默认 `https://api.openai.com/v1`）、`DSH_EVAL_TEMPERATURE`（默认 0）、`DSH_EVAL_MAX_TOKENS`（默认 2000）、`DSH_EVAL_TIMEOUT_MS`（默认 120000）。脚本在结果中记录模型名、端点、采样参数与任务集。
- 任务集 `benchmarks/live-tasks.json` 每条含 `id`、`prompt`、`modules`（要拼入系统提示的词模块）、`checks`。两套提示词使用同一组任务、同一 `max_tokens` 与同一采样参数。
- 输出按 variant（`current` / `baseline`）记录每条任务的通过/失败、失败项、模型响应摘要、prompt/completion token、缓存 token、缓存命中率与估算成本；`--out=` 保存完整 JSON 供复查。
- 不做在线评测时，不引用任何“真实模型通过率”数字；离线字符/token 差异只能说明成本，不说明行为效果。

## 4 IFEval 类可验证指令检查

任务 `checks` 使用确定性函数，不依赖模型自评：`contains` / `not_contains`（value 字符串）、`regex`（pattern + 可选 flags）、`min_chars` / `max_chars`、`bullet_count` / `numbered_count`（min/max）、`json_valid`、`json_fields`（fields 数组）、`startswith` / `endswith`、`heading`（检查指定 Markdown 标题行）。样例应覆盖模型容易违反的格式类指令（字数、要点数、必须词、JSON 结构、否定约束等），把“指令遵循准确率”作为 A/B 的主指标之一。
- 任务定义缺 `checks` 或出现未知 `type` 会直接报错退出；`benchmarks/live-tasks.json` 是默认任务集，可用 `--tasks=` 指向自己的任务文件。

## 5 缓存命中率与 token 成本

- 真实 API 返回 usage 时记录：`prompt_tokens`（或 `input_tokens`）、`completion_tokens`（或 `output_tokens`）、缓存 token（OpenAI-compatible `prompt_tokens_details.cached_tokens` 或 `prompt_cache_hit_tokens`）。缓存命中率 = 缓存命中的 prompt token / 总 prompt token。
- 成本估算需要显式设置环境变量 `DSH_EVAL_INPUT_PRICE_PER_MTOK`、`DSH_EVAL_OUTPUT_PRICE_PER_MTOK`，可选 `DSH_EVAL_CACHED_INPUT_PRICE_PER_MTOK`（默认同普通输入价）；未设置时只记录 token，不填估算金额，避免把猜测价格写成事实。
- 系统前缀（persona、技能清单、工具定义）应保持稳定；易变内容（时间、临时上下文）放在 messages 尾部。`time-context` 的核实结论见 `rationale.md`。本次评测只能记录给定平台返回的缓存命中率，不能据此推断所有供应商的缓存策略。

## 6 判定与记录

- 离线必过：`doctor.mjs` 失败为 0、正例全过、负例全部按预期失败、`eval-prompt --compare` 差异已核对并记录。
- 真实模型 A/B 仅用于**修改提示词/规则后的回归评估**，不用于笔记生成的默认流程；笔记是一次性完整生成，质量靠 `writing.md` §4–§5 在首次编写与编辑压缩时自检。A/B 必含固定模型/采样参数、同一任务集、IFEval 类检查通过率、每 variant 的 token 与缓存命中率；不默认追加抽样人工评审，用户主动要求复核时再做。
- 机器检查只防漏项，不能替代写作时的语义质量自检；A/B 结果也不能替代首次写作质量。
