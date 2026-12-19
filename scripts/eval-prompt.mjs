#!/usr/bin/env node
// eval-prompt.mjs — 提示词成本统计 + 固定样例/负例回归 + 可选真实模型 A/B（零依赖）。
//
// 用法：
//   node scripts/eval-prompt.mjs [--json] [--root=<目录>] [--no-bench]
//     [--compare=benchmarks/baseline.json] [--version=<标签>]
//   node scripts/eval-prompt.mjs --live [--dry-run] [--tasks=benchmarks/live-tasks.json]
//     [--baseline-root=<目录>] [--out=<json 文件>]
//
// live 模式环境变量：
//   DSH_EVAL_API_KEY 或 OPENAI_API_KEY（必填；dry-run 可不填）
//   DSH_EVAL_MODEL（必填）、DSH_EVAL_BASE_URL（默认 https://api.openai.com/v1）
//   DSH_EVAL_TEMPERATURE（默认 0）、DSH_EVAL_MAX_TOKENS（默认 2000）
//   DSH_EVAL_INPUT_PRICE_PER_MTOK / DSH_EVAL_OUTPUT_PRICE_PER_MTOK /
//   DSH_EVAL_CACHED_INPUT_PRICE_PER_MTOK（美元/百万 token；不给则只记 token，不估金额）
//
// 说明：近似 token = 中文字符数 + 其余字符数 / 4（仅作成本对比的粗估）；
// 真实成本以 API usage 为准。离线模式不发网络请求，见 references/prompt-eval.md。

import {
  readFileSync, readdirSync, statSync, existsSync, writeFileSync,
  openSync, closeSync, mkdtempSync, rmSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SELF_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const JSON_OUT = argv.includes("--json");
const NO_BENCH = argv.includes("--no-bench");
const LIVE = argv.includes("--live");
const DRY_RUN = argv.includes("--dry-run");
const rootArg = argv.find(a => a.startsWith("--root="));
const compareArg = argv.find(a => a.startsWith("--compare="));
const versionArg = argv.find(a => a.startsWith("--version="));
const tasksArg = argv.find(a => a.startsWith("--tasks="));
const baselineRootArg = argv.find(a => a.startsWith("--baseline-root="));
const outArg = argv.find(a => a.startsWith("--out="));
const ROOT = rootArg ? resolve(rootArg.slice("--root=".length)) : SELF_ROOT;

const readAt = (root, rel) => readFileSync(join(root, rel), "utf8");
const hasAt = (root, rel) => existsSync(join(root, rel));
const readText = (rel) => readAt(ROOT, rel);
const has = (rel) => hasAt(ROOT, rel);

function approxTokens(text) {
  const cjk = (text.match(/[\u3400-\u9fff\uf900-\ufaff]/g) ?? []).length;
  return Math.ceil(cjk + (text.length - cjk) / 4);
}

function stripFrontmatter(text) {
  const m = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/.exec(text);
  return m ? text.slice(m[0].length) : text;
}

function extractPersonaText(yml) {
  const marker = /^\s+prefix: \|-\s*$/m.exec(yml);
  if (!marker) return "";
  const start = marker.index + marker[0].length;
  const indent = /^\s*/.exec(marker[0])[0].length + 2;
  const lines = yml.slice(start).split("\n");
  const body = [];
  for (const line of lines) {
    if (line.trim() === "") { body.push(""); continue; }
    const leading = /^ */.exec(line)[0].length;
    if (leading < indent) break;
    body.push(line.slice(indent));
  }
  return body.join("\n").trim();
}

function collectFiles(dir, base = dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) collectFiles(full, base, out);
    else if (name.endsWith(".md")) out.push(full);
  }
  return out.sort();
}

function loadParts(root) {
  const yml = hasAt(root, "cordis.patch.yml") ? readAt(root, "cordis.patch.yml") : "";
  const persona = extractPersonaText(yml);
  const skillRaw = hasAt(root, "skills/courseware-notes/SKILL.md")
    ? readAt(root, "skills/courseware-notes/SKILL.md") : "";
  const skillCore = stripFrontmatter(skillRaw);
  const frontmatter = skillRaw.slice(0, skillRaw.length - skillCore.length);
  const modules = {};
  const moduleDir = join(root, "skills", "courseware-notes", "references");
  if (existsSync(moduleDir)) {
    for (const name of readdirSync(moduleDir).filter(n => n.endsWith(".md")).sort()) {
      modules[name.replace(/\.md$/, "")] = readAt(root,
        join("skills", "courseware-notes", "references", name));
    }
  }
  return { persona, skillCore, frontmatter, modules };
}

function measurePrompt(root = ROOT) {
  const { persona, skillCore, frontmatter, modules } = loadParts(root);
  const moduleStats = {};
  for (const [name, text] of Object.entries(modules)) {
    moduleStats[name] = { chars: text.length, approxTokens: approxTokens(text) };
  }
  const residentChars = persona.length + frontmatter.length;
  const residentApproxTokens = approxTokens(persona) + approxTokens(frontmatter);
  const typicalLoads = {};
  const combos = [
    ["A 整理课件", ["extract", "design", "recall", "eval", "writing", "safety", "research"]],
    ["B 题目集", ["problems-deepdive", "eval", "writing", "safety"]],
    ["改提示词/评测", ["eval", "prompt-eval", "rationale"]],
    ["大批量编排", ["orchestration", "eval", "safety", "research"]],
  ];
  for (const [label, names] of combos) {
    const files = names.map(n => modules[n] ?? "").join("\n");
    const text = persona + "\n" + skillCore + "\n" + files;
    typicalLoads[label] = { chars: text.length, approxTokens: approxTokens(text) };
  }
  return {
    version: versionArg ? versionArg.slice("--version=".length)
      : (hasAt(root, "package.json")
        ? JSON.parse(readAt(root, "package.json")).version : "unknown"),
    personaChars: persona.length,
    personaApproxTokens: approxTokens(persona),
    skillFrontmatterChars: frontmatter.length,
    skillCoreChars: skillCore.length,
    skillCoreApproxTokens: approxTokens(skillCore),
    modules: moduleStats,
    residentChars,
    residentApproxTokens,
    typicalLoads,
  };
}

function runEvalNotes(file, extra = []) {
  const args = [join(SELF_ROOT, "scripts", "eval-notes.mjs"), file, ...extra];
  // 不用 pipe：Windows + DSH 沙箱禁止子进程命名管道。stdout/stderr 重定向到临时文件再读。
  const tempDir = mkdtempSync(join(tmpdir(), "dsh-notes-eval-"));
  const outFile = join(tempDir, "out.txt");
  let fd = null;
  try {
    fd = openSync(outFile, "w");
    const r = spawnSync(process.execPath, args, { stdio: ["ignore", fd, fd] });
    closeSync(fd);
    fd = null;
    const out = existsSync(outFile) ? readFileSync(outFile, "utf8") : "";
    if (r.error) return { passed: false, output: `${out}${r.error.message ?? r.error}\n` };
    return { passed: r.status === 0, output: out };
  } catch (err) {
    const out = existsSync(outFile) ? readFileSync(outFile, "utf8") : "";
    return { passed: false, output: out };
  } finally {
    if (fd !== null) closeSync(fd);
    rmSync(tempDir, { recursive: true, force: true });
  }
}

function runBenchmarks() {
  const fixtureDir = join(SELF_ROOT, "benchmarks", "fixtures");
  const files = collectFiles(fixtureDir);
  const results = [];
  for (const file of files) {
    const r = runEvalNotes(file, ["--all"]);
    results.push({ file: file.slice(fixtureDir.length + 1).replaceAll("\\", "/"), passed: r.passed });
  }
  const passed = results.filter(r => r.passed).length;
  return { total: results.length, passed, passRate: results.length ? passed / results.length : 0, files: results };
}

function runNegativeTests() {
  const negDir = join(SELF_ROOT, "benchmarks", "negative");
  const manifestPath = join(negDir, "manifest.json");
  if (!existsSync(manifestPath)) return null;
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  const results = [];
  for (const c of manifest.cases ?? []) {
    const file = join(negDir, c.file);
    const r = existsSync(file) ? runEvalNotes(file, ["--all"])
      : { passed: true, output: `[setup error] 负例文件不存在：${c.file}` };
    const failedAsExpected = !r.passed;
    const hit = typeof c.expect === "string" ? r.output.includes(c.expect) : false;
    results.push({
      file: c.file,
      expect: c.expect ?? null,
      failedAsExpected,
      expectHit: hit,
      passed: failedAsExpected && hit,
    });
  }
  const passed = results.filter(r => r.passed).length;
  return { total: results.length, passed, passRate: results.length ? passed / results.length : 0, cases: results };
}

// ---------- live A/B：OpenAI 兼容 /chat/completions ----------

const CHECK_TYPES = new Set([
  "contains", "not_contains", "regex", "min_chars", "max_chars",
  "bullet_count", "numbered_count", "json_valid", "json_fields",
  "startswith", "endswith", "heading",
]);

function validateChecks(task) {
  if (!Array.isArray(task.checks) || task.checks.length === 0) {
    throw new Error(`任务 ${task.id} 缺少 checks`);
  }
  for (const c of task.checks) {
    if (!CHECK_TYPES.has(c.type)) throw new Error(`任务 ${task.id} 有未知检查类型：${c.type}`);
  }
}

function countLines(text, re) {
  return text.split(/\r?\n/).filter(line => re.test(line)).length;
}

function runCheck(content, c) {
  switch (c.type) {
    case "contains": return content.includes(c.value);
    case "not_contains": return !content.includes(c.value);
    case "regex": return new RegExp(c.pattern, c.flags ?? "").test(content);
    case "min_chars": return content.length >= c.value;
    case "max_chars": return content.length <= c.value;
    case "bullet_count": {
      const n = countLines(content, /^\s*[-*]\s+/);
      return n >= (c.min ?? 0) && n <= (c.max ?? Number.POSITIVE_INFINITY);
    }
    case "numbered_count": {
      const n = countLines(content, /^\s*\d+[.)]\s+/);
      return n >= (c.min ?? 0) && n <= (c.max ?? Number.POSITIVE_INFINITY);
    }
    case "json_valid": {
      try { JSON.parse(content); return true; } catch { return false; }
    }
    case "json_fields": {
      try {
        const v = JSON.parse(content);
        return !!v && typeof v === "object" && !Array.isArray(v)
          && (c.fields ?? []).every(k => Object.hasOwn(v, k));
      } catch { return false; }
    }
    case "startswith": return content.trim().startsWith(c.value);
    case "endswith": return content.trim().endsWith(c.value);
    case "heading": {
      const esc = c.value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`^#{1,6}\\s+${esc}\\s*$`, "m").test(content);
    }
    default: return false;
  }
}

function normalizeUsage(u) {
  if (!u) return null;
  const input = u.prompt_tokens ?? u.input_tokens ?? 0;
  const output = u.completion_tokens ?? u.output_tokens ?? 0;
  const cached = u.prompt_tokens_details?.cached_tokens
    ?? u.prompt_cache_hit_tokens ?? u.cached_tokens ?? 0;
  return {
    inputTokens: input,
    outputTokens: output,
    cachedTokens: cached,
    cacheHitRate: input > 0 ? cached / input : null,
    totalTokens: u.total_tokens ?? input + output,
  };
}

function numberEnv(name) {
  const v = process.env[name];
  if (v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function estimateCost(usage, prices) {
  if (!usage || !prices.input || !prices.output) return null;
  const cachedPrice = prices.cached ?? prices.input;
  const uncached = Math.max(0, usage.inputTokens - usage.cachedTokens);
  return (uncached * prices.input + usage.cachedTokens * cachedPrice
    + usage.outputTokens * prices.output) / 1_000_000;
}

function buildSystem(root, names = []) {
  const p = loadParts(root);
  const chosen = names.map(n => p.modules[n]).filter(Boolean);
  return [p.persona, p.skillCore, ...chosen].filter(Boolean).join("\n\n");
}

function validateTaskFile(tasks) {
  if (!Array.isArray(tasks) || tasks.length === 0) throw new Error("tasks 文件必须是非空数组");
  for (const t of tasks) {
    if (!t.id || !t.prompt) throw new Error("每个任务必须有 id 和 prompt");
    validateChecks(t);
  }
}

async function callChat(cfg, system, user, maxTokens) {
  if (typeof fetch !== "function") throw new Error("当前 Node 没有 fetch，需要 Node 18+");
  const endpoint = `${cfg.baseUrl.replace(/\/+$/, "")}/chat/completions`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);
  const started = Date.now();
  try {
    const body = {
      model: cfg.model,
      temperature: cfg.temperature,
      max_tokens: maxTokens,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    };
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const raw = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${raw.slice(0, 500)}`);
    const data = JSON.parse(raw);
    const msg = data.choices?.[0]?.message?.content ?? "";
    const content = Array.isArray(msg)
      ? msg.map(part => typeof part === "string" ? part : (part.text ?? "")).join("")
      : String(msg);
    return { content, rawUsage: data.usage ?? null, latencyMs: Date.now() - started };
  } finally {
    clearTimeout(timer);
  }
}

function sumUsage(items) {
  const ok = items.filter(x => x.usage);
  if (ok.length === 0) return null;
  const inputTokens = ok.reduce((a, x) => a + x.usage.inputTokens, 0);
  const outputTokens = ok.reduce((a, x) => a + x.usage.outputTokens, 0);
  const cachedTokens = ok.reduce((a, x) => a + x.usage.cachedTokens, 0);
  return {
    inputTokens,
    outputTokens,
    cachedTokens,
    cacheHitRate: inputTokens > 0 ? cachedTokens / inputTokens : null,
    totalTokens: ok.reduce((a, x) => a + x.usage.totalTokens, 0),
  };
}

async function runLive() {
  const tasksPath = tasksArg ? resolve(tasksArg.slice("--tasks=".length))
    : join(SELF_ROOT, "benchmarks", "live-tasks.json");
  if (!existsSync(tasksPath)) throw new Error(`tasks 文件不存在：${tasksPath}`);
  const tasks = JSON.parse(readFileSync(tasksPath, "utf8").replace(/^\uFEFF/, ""));
  validateTaskFile(tasks);

  const baselineRoot = baselineRootArg ? resolve(baselineRootArg.slice("--baseline-root=".length)) : null;
  if (baselineRoot && !existsSync(baselineRoot)) throw new Error(`baseline-root 不存在：${baselineRoot}`);
  const variants = [{ name: "current", root: ROOT }];
  if (baselineRoot) variants.push({ name: "baseline", root: baselineRoot });

  const cfg = {
    apiKey: process.env.DSH_EVAL_API_KEY ?? process.env.OPENAI_API_KEY ?? "",
    model: process.env.DSH_EVAL_MODEL ?? "",
    baseUrl: process.env.DSH_EVAL_BASE_URL ?? "https://api.openai.com/v1",
    temperature: numberEnv("DSH_EVAL_TEMPERATURE") ?? 0,
    timeoutMs: numberEnv("DSH_EVAL_TIMEOUT_MS") ?? 120000,
  };
  const maxTokens = numberEnv("DSH_EVAL_MAX_TOKENS") ?? 2000;
  const prices = {
    input: numberEnv("DSH_EVAL_INPUT_PRICE_PER_MTOK"),
    output: numberEnv("DSH_EVAL_OUTPUT_PRICE_PER_MTOK"),
    cached: numberEnv("DSH_EVAL_CACHED_INPUT_PRICE_PER_MTOK"),
  };
  const pricesAvailable = prices.input !== null && prices.output !== null;

  const plan = tasks.map(task => ({
    id: task.id,
    checks: task.checks.map(c => c.type),
    modules: task.modules ?? [],
  }));

  const baseResult = {
    mode: DRY_RUN ? "dry-run" : "live",
    endpoint: `${cfg.baseUrl.replace(/\/+$/, "")}/chat/completions`,
    model: cfg.model || null,
    sampling: { temperature: cfg.temperature, maxTokens },
    pricesAvailable,
    variants: variants.map(v => ({ name: v.name, root: v.root })),
    tasks: plan,
  };

  if (DRY_RUN) {
    for (const task of tasks) {
      for (const variant of variants) {
        const system = buildSystem(variant.root, task.modules ?? []);
        console.log(`[dry-run] ${task.id} / ${variant.name}: system ${system.length} 字符（≈${approxTokens(system)} token），checks ${task.checks.map(c => c.type).join(",")}`);
      }
    }
    return baseResult;
  }

  if (!cfg.apiKey) throw new Error("--live 需要环境变量 DSH_EVAL_API_KEY 或 OPENAI_API_KEY");
  if (!cfg.model) throw new Error("--live 需要环境变量 DSH_EVAL_MODEL");
  if (typeof fetch !== "function") throw new Error("当前 Node 没有 fetch，需要 Node 18+");

  const results = [];
  for (const task of tasks) {
    for (const variant of variants) {
      const system = buildSystem(variant.root, task.modules ?? []);
      const record = {
        taskId: task.id,
        variant: variant.name,
        root: variant.root,
        systemChars: system.length,
        systemApproxTokens: approxTokens(system),
        checks: [],
        checkPassRate: null,
        response: null,
        usage: null,
        costUSD: null,
        latencyMs: null,
        error: null,
      };
      try {
        const res = await callChat(cfg, system, task.prompt, maxTokens);
        record.response = res.content;
        record.usage = normalizeUsage(res.rawUsage);
        record.costUSD = estimateCost(record.usage, prices);
        record.latencyMs = res.latencyMs;
        record.checks = task.checks.map(c => ({
          type: c.type,
          label: JSON.stringify(c),
          passed: runCheck(res.content, c),
        }));
        record.checkPassRate = record.checks.length
          ? record.checks.filter(c => c.passed).length / record.checks.length : null;
      } catch (err) {
        record.error = err instanceof Error ? err.message : String(err);
      }
      results.push(record);
    }
  }

  const summary = {};
  for (const variant of variants) {
    const rows = results.filter(r => r.variant === variant.name);
    const usage = sumUsage(rows);
    const checkRows = rows.flatMap(r => r.checks);
    summary[variant.name] = {
      calls: rows.length,
      errors: rows.filter(r => r.error).length,
      checksPassed: checkRows.filter(c => c.passed).length,
      checksTotal: checkRows.length,
      checkPassRate: checkRows.length
        ? checkRows.filter(c => c.passed).length / checkRows.length : null,
      usage,
      cacheHitRate: usage ? usage.cacheHitRate : null,
      costUSD: pricesAvailable && usage
        ? rows.reduce((a, r) => a + (r.costUSD ?? 0), 0) : null,
      avgLatencyMs: rows.filter(r => r.latencyMs !== null).length
        ? Math.round(rows.filter(r => r.latencyMs !== null)
          .reduce((a, r) => a + r.latencyMs, 0) / rows.filter(r => r.latencyMs !== null).length)
        : null,
    };
  }
  return { ...baseResult, results, summary };
}

const output = { prompt: measurePrompt(ROOT) };
if (!NO_BENCH) {
  output.benchmarks = runBenchmarks();
  output.negative = runNegativeTests();
}
if (compareArg) {
  const baselinePath = resolve(compareArg.slice("--compare=".length));
  if (existsSync(baselinePath)) {
    const base = JSON.parse(readFileSync(baselinePath, "utf8").replace(/^\uFEFF/, ""));
    output.baseline = base;
    output.delta = {
      personaChars: output.prompt.personaChars - (base.prompt?.personaChars ?? 0),
      skillCoreChars: output.prompt.skillCoreChars - (base.prompt?.skillCoreChars ?? 0),
      residentChars: output.prompt.residentChars - (base.prompt?.residentChars ?? 0),
      residentApproxTokens: output.prompt.residentApproxTokens - (base.prompt?.residentApproxTokens ?? 0),
    };
  } else {
    console.error(`基线文件不存在：${baselinePath}`);
    process.exitCode = 2;
  }
}
if (LIVE || DRY_RUN) {
  try {
    output.liveEval = await runLive();
  } catch (err) {
    output.liveEval = { error: err instanceof Error ? err.message : String(err) };
    process.exitCode = 1;
  }
}
if (outArg) {
  writeFileSync(outArg.slice("--out=".length), JSON.stringify(output, null, 2), "utf8");
}

if (JSON_OUT) {
  console.log(JSON.stringify(output, null, 2));
} else {
  const p = output.prompt;
  console.log(`提示词成本 @ ${ROOT}（版本 ${p.version}）\n`);
  console.log(`常驻：persona ${p.personaChars} 字符（≈${p.personaApproxTokens} token）+ 技能清单 frontmatter ${p.skillFrontmatterChars} 字符 = ${p.residentChars} 字符（≈${p.residentApproxTokens} token）`);
  console.log(`载入技能后核心正文：${p.skillCoreChars} 字符（≈${p.skillCoreApproxTokens} token）`);
  console.log("按需模块：");
  for (const [name, m] of Object.entries(p.modules)) {
    console.log(`  ${name.padEnd(18)} ${String(m.chars).padStart(6)} 字符（≈${m.approxTokens} token）`);
  }
  console.log("典型任务加载总成本：");
  for (const [label, t] of Object.entries(p.typicalLoads)) {
    console.log(`  ${label.padEnd(10)} ${String(t.chars).padStart(6)} 字符（≈${t.approxTokens} token）`);
  }
  if (output.benchmarks) {
    const b = output.benchmarks;
    console.log(`\n固定样例：${b.passed}/${b.total} 通过（${Math.round(b.passRate * 100)}%）`);
    for (const f of b.files) console.log(`  ${f.passed ? "[ OK ]" : "[FAIL]"} ${f.file}`);
  }
  if (output.negative) {
    const n = output.negative;
    console.log(`\n负例回归：${n.passed}/${n.total} 命中（${Math.round(n.passRate * 100)}%）`);
    for (const c of n.cases) console.log(`  ${c.passed ? "[ OK ]" : "[FAIL]"} ${c.file} — 期望失败信息：${c.expect}`);
  }
  if (output.delta) {
    console.log(`\n相对基线（${output.baseline.version ?? output.baseline.prompt?.version ?? "?"}）：persona ${signed(output.delta.personaChars)} 字符，技能核心 ${signed(output.delta.skillCoreChars)} 字符，常驻合计 ${signed(output.delta.residentChars)} 字符（≈${signed(output.delta.residentApproxTokens)} token）`);
  }
  if (output.liveEval) {
    const l = output.liveEval;
    console.log("\n真实模型 A/B：");
    if (l.error) {
      console.log(`  [FAIL] ${l.error}`);
    } else if (l.mode === "dry-run") {
      console.log(`  dry-run：model=${l.model ?? "(未设置 DSH_EVAL_MODEL)"}，任务 ${l.tasks.length} 个，变体 ${l.variants.map(v => v.name).join("/")}`);
    } else {
      for (const [name, s] of Object.entries(l.summary)) {
        console.log(`  ${name}: calls ${s.calls}，errors ${s.errors}，checks ${s.checksPassed}/${s.checksTotal}，tokens ${s.usage?.totalTokens ?? 0}（cached ${s.usage?.cachedTokens ?? 0}，命中率 ${s.cacheHitRate === null ? "N/A" : `${(s.cacheHitRate * 100).toFixed(1)}%`}）${s.costUSD === null ? "，金额未配置价格" : `，估算 $${s.costUSD.toFixed(6)}`}`);
      }
    }
  }
}

function signed(n) { return n >= 0 ? `+${n}` : `${n}`; }

if (output.benchmarks && output.benchmarks.total > 0
  && output.benchmarks.passed !== output.benchmarks.total) {
  process.exitCode = 1;
}
if (output.negative && output.negative.total > 0
  && output.negative.passed !== output.negative.total) {
  process.exitCode = 1;
}
if (output.liveEval && output.liveEval.error) process.exitCode = 1;
if (output.liveEval && output.liveEval.mode === "live" && output.liveEval.summary) {
  const bad = Object.values(output.liveEval.summary)
    .some(s => s.errors > 0 || (s.checksTotal > 0 && s.checksPassed !== s.checksTotal));
  if (bad) process.exitCode = 1;
}
