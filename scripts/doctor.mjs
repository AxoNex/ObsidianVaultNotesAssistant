#!/usr/bin/env node
/**
 * doctor.mjs —— 安装前后自检：确认这个 bundle 结构完整、能被 DSH 正常装载，
 * 并检查笔记流程要用到的本机工具链（LibreOfficeKit、内置 Python 模块、技能）。
 *
 * 零依赖，只用 node 内置模块。退出码：0 = 全部必需项通过，1 = 有必需项失败。
 *
 *   node scripts/doctor.mjs            # 人读报告
 *   node scripts/doctor.mjs --json     # 机器可读（CI / 其他 agent 用）
 */
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { execFileSync } from "node:child_process"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const JSON_OUT = process.argv.includes("--json")

/** @type {{level: "ok"|"warn"|"fail", scope: string, title: string, detail?: string}[]} */
const results = []
const record = (level, scope, title, detail) => results.push({ level, scope, title, detail })

const read = (relative) => readFileSync(join(ROOT, relative), "utf8")
const has = (relative) => existsSync(join(ROOT, relative))

// ---------------------------------------------------------------- 1. bundle 结构
function checkBundle() {
  const required = [
    "package.json",
    "index.js",
    "cordis.patch.yml",
    "lib/skill.mjs",
    "skills/courseware-notes/SKILL.md",
    "scripts/eval-notes.mjs",
    "scripts/eval-prompt.mjs",
    "scripts/migrate-notes.mjs",
    "benchmarks/negative/manifest.json",
    "benchmarks/live-tasks.json",
  ]
  for (const file of required) {
    if (has(file)) record("ok", "bundle", `文件存在：${file}`)
    else record("fail", "bundle", `文件缺失：${file}`)
  }
  if (!has("package.json")) return

  let pkg
  try {
    pkg = JSON.parse(read("package.json"))
  } catch (error) {
    record("fail", "bundle", "package.json 不是合法 JSON", String(error))
    return
  }

  if (pkg.name === "dsh-agent-preset-notes") record("ok", "bundle", `包名：${pkg.name}`)
  else record("fail", "bundle", `包名应为 dsh-agent-preset-notes，实际：${pkg.name}`)

  const patches = pkg?.dsh?.bundle?.patch
  if (Array.isArray(patches) && patches.length > 0) {
    for (const patch of patches) {
      if (has(patch)) record("ok", "bundle", `dsh.bundle.patch 指向存在：${patch}`)
      else record("fail", "bundle", `dsh.bundle.patch 指向不存在的文件：${patch}`)
    }
  } else {
    record("fail", "bundle", "package.json 缺少 dsh.bundle.patch")
  }

  const skillExport = pkg?.exports?.["./skill.mjs"]
  if (skillExport && has(skillExport)) record("ok", "bundle", `导出入口可用：exports["./skill.mjs"] → ${skillExport}`)
  else record("fail", "bundle", `exports["./skill.mjs"] 缺失或指向不存在的文件（实际：${skillExport}）`)
}

// ---------------------------------------------------------------- 2. 预设补丁
function checkPatch() {
  if (!has("cordis.patch.yml")) return
  const yml = read("cordis.patch.yml")
  const anchors = [
    ["插入行 id", "- id: preset-notes"],
    ["预设 id", "id: notes"],
    ["预设显示名", "name: 课件笔记整理 · Obsidian"],
    ["运行时技能行", "dsh-agent-preset-notes/skill.mjs"],
    ["技能文件系统提供者", "- id: skill-filesystem"],
    ["技能工具", "- id: tool-skill"],
    ["联网工具", "- id: tool-web"],
    ["人物设定", "- id: persona"],
    ["自学设计原则（persona §3）", "## 3 笔记设计原则"],
    ["联网补全标注（persona §2）", "## 2 联网补全与标注"],
    ["写作梯度确认（persona §0）", "写作梯度"],
    ["原文缺口标注（persona §2）", "原文缺口"],
    ["编辑压缩步骤（persona §5）", "编辑压缩"],
  ]
  for (const [label, needle] of anchors) {
    if (yml.includes(needle)) record("ok", "patch", `${label}：${needle}`)
    else record("fail", "patch", `缺少${label}（应为 ${needle}）`)
  }

  // 子行模块路径必须是包名子路径：loader 按 profile 目录解析，相对路径会失效
  const relativeSubRow = /name:\s*\.\/(?!cordis)\S+\.m?js/.test(yml)
  if (relativeSubRow) record("fail", "patch", "发现 ./xxx.mjs 形式的子行 name：预设子行按 profile 目录解析，必须写成 dsh-agent-preset-notes/xxx.mjs")
  else record("ok", "patch", "子行模块均使用包名子路径")

  checkPersonaBudget(yml)
  checkPromptStats(yml)
}

// persona.prefix 是常驻预设提示词，每轮请求都付费：依据指令过载研究（规则越多遵守度
// 越低、长上下文注意力稀释），给它设体积预算。超限不判 fail（结构没坏），但提醒作者
// 精简/去重/下沉到技能，而不是继续堆规则。
const PERSONA_WARN_CHARS = 6000
const PERSONA_MAX_CHARS = 9000

function extractPersonaText(yml) {
  const marker = /^\s+prefix: \|-\s*$/m.exec(yml)
  if (!marker) return ""
  const start = marker.index + marker[0].length
  const indent = /^\s*/.exec(marker[0])[0].length + 2 // 块标量内容比 prefix 行再缩进一级
  const lines = yml.slice(start).split("\n")
  const body = []
  for (const line of lines) {
    if (line.trim() === "") { body.push(""); continue }
    const leading = /^ */.exec(line)[0].length
    if (leading < indent) break
    body.push(line.slice(indent))
  }
  return body.join("\n").trim()
}

function checkPersonaBudget(yml) {
  const text = extractPersonaText(yml)
  if (!text) {
    record("warn", "patch", "未找到 persona prefix 块标量，跳过体积检查")
    return
  }
  const sections = (text.match(/^## /gm) ?? []).length
  if (text.length > PERSONA_MAX_CHARS) {
    record("fail", "patch", `persona 过长：${text.length} 字符（预算 ${PERSONA_MAX_CHARS}）——请精简去重、把「怎么做」下沉到 SKILL.md`, `${sections} 个小节`)
  } else if (text.length > PERSONA_WARN_CHARS) {
    record("warn", "patch", `persona 偏长：${text.length} 字符（建议 ≤ ${PERSONA_WARN_CHARS}）——指令密度越高遵守度越低，考虑精简`, `${sections} 个小节`)
  } else {
    record("ok", "patch", `persona 体积：${text.length} 字符（预算内，≤ ${PERSONA_WARN_CHARS} 为优）`, `${sections} 个小节`)
  }
}

// 近似 token：中文（含全角）按 1 字 ≈ 1 token，其余按 4 字符 ≈ 1 token；仅作成本对比的粗估。
function approxTokens(text) {
  const cjk = (text.match(/[\u3400-\u9fff\uf900-\ufaff]/g) ?? []).length
  return Math.ceil(cjk + (text.length - cjk) / 4)
}

function stripFrontmatter(text) {
  const m = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/.exec(text)
  return m ? text.slice(m[0].length) : text
}

const PROMPT_MODULE_WARN_CHARS = 14000

function checkPromptStats(yml) {
  if (!has("skills/courseware-notes/SKILL.md")) return
  const persona = extractPersonaText(yml)
  const skillRaw = read("skills/courseware-notes/SKILL.md")
  const skillBody = stripFrontmatter(skillRaw)
  const frontmatter = skillRaw.slice(0, skillRaw.length - skillBody.length)
  record("ok", "prompt",
    `常驻成本：persona ${persona.length} 字符（≈${approxTokens(persona)} token）；技能清单 frontmatter ${frontmatter.length} 字符（≈${approxTokens(frontmatter)} token）`,
    `载入技能后另计 SKILL.md 正文 ${skillBody.length} 字符（≈${approxTokens(skillBody)} token）`)

  const moduleDir = join(ROOT, "skills", "courseware-notes", "references")
  if (!existsSync(moduleDir)) return
  const sizes = []
  const big = []
  for (const name of readdirSync(moduleDir).filter(n => n.endsWith(".md")).sort()) {
    const text = read(`skills/courseware-notes/references/${name}`)
    sizes.push(`${name.replace(/\.md$/, "")}=${text.length}（≈${approxTokens(text)}）`)
    if (text.length > PROMPT_MODULE_WARN_CHARS) big.push(`${name} ${text.length}`)
  }
  record(big.length ? "warn" : "ok", "prompt",
    `按需模块字符（≈token）：${sizes.join(" / ")}`,
    big.length ? `模块超过 ${PROMPT_MODULE_WARN_CHARS} 字符告警：${big.join("、")}——再拆或下沉细节` : undefined)

  const loadSet = (names) => {
    const files = names.map(n => read(`skills/courseware-notes/references/${n}.md`)).join("\n")
    return persona + skillBody + files
  }
  const combos = [
    ["A 整理课件", ["extract", "design", "recall", "eval", "writing", "safety", "research"]],
    ["B 题目集", ["problems-deepdive", "eval", "writing", "safety"]],
    ["改提示词/评测", ["eval", "prompt-eval", "rationale"]],
    ["大批量编排", ["orchestration", "eval", "safety", "research"]],
  ]
  const lines = combos.map(([label, names]) => {
    const total = loadSet(names)
    return `${label}=${total.length}字符（≈${approxTokens(total)} token）`
  })
  record("ok", "prompt", `典型任务加载总成本（persona+SKILL 正文+模块）：${lines.join("；")}`)
}

// ---------------------------------------------------------------- 3. 技能文件
async function checkSkill() {
  if (!has("lib/skill.mjs")) return
  let loadSkill, parseFrontmatter, checkModule
  try {
    checkModule = await import(pathToFileURL(join(ROOT, "lib", "skill.mjs")).href)
    ;({ loadSkill, parseFrontmatter } = checkModule)
  } catch (error) {
    record("fail", "skill", "lib/skill.mjs 无法导入", String(error))
    return
  }
  try {
    const raw = read("skills/courseware-notes/SKILL.md")
    const { fields, body } = parseFrontmatter(raw)
    if (fields.name === "courseware-notes") record("ok", "skill", "frontmatter name：courseware-notes")
    else record("fail", "skill", `frontmatter name 应为 courseware-notes，实际：${fields.name}`)
    if (fields.description && fields.description.length >= 20) {
      record("ok", "skill", `frontmatter description：${fields.description.length} 字符`)
    } else {
      record("fail", "skill", "frontmatter description 缺失或过短（技能清单看不出来它就等于没用）")
    }
    if (fields.whenToUse) record("ok", "skill", "frontmatter whenToUse 已填写")
    else record("warn", "skill", "frontmatter 没有 whenToUse（建议补上，提高按需加载命中率）")
    record("ok", "skill", `正文 ${body.trim().length} 字符`)

    const skill = loadSkill()
    if (skill.content.length > 0 && skill.resourceBase.path.endsWith("courseware-notes")) {
      record("ok", "skill", "loadSkill() 可构造运行时技能对象")
    } else {
      record("fail", "skill", "loadSkill() 结果异常")
    }

    // 模块化：核心 SKILL.md 只做路由，细则放在 references/ 下。逐个确认模块存在且被核心引用，
    // 避免新增模块忘了登记、或核心指向一个不存在的文件（read 失败后 agent 只能凭记忆写）。
    const REFERENCE_MODULES = [
      "extract", "design", "recall", "lab", "problems-deepdive", "orchestration",
      "eval", "prompt-eval", "rationale", "safety", "writing", "research",
    ]
    for (const moduleName of REFERENCE_MODULES) {
      const rel = `skills/courseware-notes/references/${moduleName}.md`
      if (!has(rel)) {
        record("fail", "skill", `缺少技能模块：${rel}`)
        continue
      }
      const moduleText = read(rel)
      if (moduleText.trim().length < 200) record("fail", "skill", `技能模块内容过短：${rel}`)
      else if (!skill.content.includes(`references/${moduleName}.md`)) {
        record("fail", "skill", `核心 SKILL.md 未路由到模块：references/${moduleName}.md`)
      } else record("ok", "skill", `模块已路由：references/${moduleName}.md`)
    }

    // 用桩 ctx 走一遍 apply()：验证注册分支真的调到 skills.register，且不抛异常。
    // 这里只测本项目的接线逻辑，不模拟 cordis 的 effect 语义。
    let registered
    const warnings = []
    const stubCtx = {
      logger: { warn: (message) => warnings.push(String(message)) },
      skills: {
        register: (value) => {
          registered = value
          return () => {}
        },
      },
      effect: (factory) => {
        const iterator = factory()
        const step = iterator.next()
        if (typeof step.value === "function") step.value()
        return () => {}
      },
    }
    await checkModule.apply(stubCtx)
    if (warnings.length > 0) record("fail", "skill", "apply() 期间有告警（技能应能一次注册成功）", warnings.join("；"))
    else if (registered?.name === "courseware-notes" && registered.content === skill.content) {
      record("ok", "skill", "apply() 通过 ctx.skills.register() 注册了 courseware-notes")
    } else {
      record("fail", "skill", `apply() 没有注册预期技能（实际：${registered?.name ?? "无"}）`)
    }
  } catch (error) {
    record("fail", "skill", "技能解析失败", String(error))
  }
}

function collectSkillFiles(dir, base = dir) {
  const out = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...collectSkillFiles(full, base))
    else out.push(full.slice(base.length + 1).replaceAll("\\", "/"))
  }
  return out.sort()
}

// ---------------------------------------------------------------- 4. 本机工具链
function findLibreOfficeKit() {
  const roots = [
    process.env.DSH_HARNESS_RESOURCES,
    join(process.env.LOCALAPPDATA ?? "", "Programs", "DeepSeek Harness", "resources"),
    join(process.env.ProgramFiles ?? "", "DeepSeek Harness", "resources"),
    join(process.env.ProgramW6432 ?? "", "DeepSeek Harness", "resources"),
  ].filter((value) => typeof value === "string" && value !== "")

  for (const resources of roots) {
    const cli = join(
      resources,
      "app.asar.unpacked",
      "dsh",
      "node_modules",
      "@deepseek-ai",
      "libreoffice-kit",
      "lib",
      "cli.js",
    )
    if (existsSync(cli)) return cli
  }
  return undefined
}

function checkToolchain() {
  const cli = findLibreOfficeKit()
  if (cli) record("ok", "toolchain", "LibreOfficeKit CLI 可用（PDF/PPT/DOC 渲染与转换）", cli)
  else record("warn", "toolchain", "未找到 LibreOfficeKit CLI：PDF 渲染 / Office 转 PDF 不可用（技能 §1 有兜底查找方式）")

  const candidates = [
    join(process.env.DSH_HOME ?? join(process.env.USERPROFILE ?? "", ".dsh"), "dsh-runtimes", "dsh-primary-runtime", "dependencies", "python", "python.exe"),
  ]
  // 平台安装的 Python 版本目录名随机器而变，按目录枚举而不是写死版本号
  const pythonRoot = join(process.env.LOCALAPPDATA ?? "", "Programs", "Python")
  try {
    for (const entry of readdirSync(pythonRoot, { withFileTypes: true })) {
      if (entry.isDirectory()) candidates.push(join(pythonRoot, entry.name, "python.exe"))
    }
  } catch {
    // 没有平台 Python 安装目录，忽略
  }
  const python = candidates.find((candidate) => candidate && existsSync(candidate))
  if (!python) {
    record("warn", "toolchain", "未找到可用 Python：DOCX/PPTX 文字抽取会退化为 LibreOfficeKit 转 PDF 再看图")
  } else {
    record("ok", "toolchain", `Python：${python}`)
    try {
      // stdio 用 inherit：DSH 的受限沙箱里子进程无法用管道（EPERM），只靠退出码判断即可。
      execFileSync(python, ["-c", "import docx, pptx, PIL"], { stdio: "inherit", timeout: 30000 })
      record("ok", "toolchain", "Python 模块齐全：python-docx / python-pptx / Pillow")
    } catch (error) {
      record("warn", "toolchain", "Python 缺少 python-docx / python-pptx / Pillow 之一，DOCX/PPTX 抽取需改用转 PDF 看图", String(error?.message ?? error))
    }
  }

  const dshHome = process.env.DSH_HOME ?? join(process.env.USERPROFILE ?? "", ".dsh")
  const globalSkill = join(dshHome, "skills", "courseware-notes", "SKILL.md")
  if (existsSync(globalSkill)) {
    const sourceDir = join(ROOT, "skills", "courseware-notes")
    const targetDir = join(dshHome, "skills", "courseware-notes")
    const sourceFiles = collectSkillFiles(sourceDir)
    const missing = sourceFiles.filter((rel) => !existsSync(join(targetDir, rel)))
    const changed = sourceFiles.filter((rel) => {
      const target = join(targetDir, rel)
      return existsSync(target) && readFileSync(target, "utf8") !== readFileSync(join(sourceDir, rel), "utf8")
    })
    if (missing.length === 0 && changed.length === 0) {
      record("ok", "toolchain", `全局技能副本（含 ${sourceFiles.length} 个文件）与仓库一致：${globalSkill}`)
    } else {
      record("warn", "toolchain", `全局技能副本与仓库不一致（缺少 ${missing.length} 个文件、内容不同 ${changed.length} 个；运行 node scripts/sync-skill.mjs 同步）：${globalSkill}`)
    }
  } else {
    record("ok", "toolchain", `未写全局技能副本（正常）：运行时技能由 lib/skill.mjs 注册；需要兜底时运行 node scripts/sync-skill.mjs`)
  }
}

// ---------------------------------------------------------------- 5. 安装状态
function checkProfile() {
  const dshHome = process.env.DSH_HOME ?? join(process.env.USERPROFILE ?? "", ".dsh")
  const profile = process.env.DSH_PROFILE ?? "desktop"
  const profileDir = join(dshHome, "profiles", profile)
  const profilePkg = join(profileDir, "package.json")
  if (!existsSync(profilePkg)) {
    record("warn", "profile", `未找到 profile：${profileDir}（不在 DSH 宿主环境里运行时忽略此项）`)
    return
  }
  let pkg
  try {
    pkg = JSON.parse(readFileSync(profilePkg, "utf8"))
  } catch (error) {
    record("warn", "profile", `profile package.json 解析失败：${profilePkg}`, String(error))
    return
  }
  const dependency = pkg?.dependencies?.["dsh-agent-preset-notes"]
  const listed = Array.isArray(pkg?.dsh?.profile?.bundles) && pkg.dsh.profile.bundles.includes("dsh-agent-preset-notes")
  if (dependency) {
    record("ok", "profile", `已作为 bundle 依赖安装：${dependency}`, listed ? "已列入 dsh.profile.bundles" : "未列入 dsh.profile.bundles")
    if (!listed) record("warn", "profile", "dsh-agent-preset-notes 不在 dsh.profile.bundles 里，patch 不会装载")
    const target = String(dependency).replace(/^link:/, "")
    if (/^[A-Za-z]:[\\/]/.test(target) && resolve(target) !== ROOT) {
      record("warn", "profile", `profile 指向的不是当前目录（${target}）：重新指向本仓库请先 remove_bundle 再 install_bundle`)
    }
  } else {
    record("warn", "profile", "profile 里没有 dsh-agent-preset-notes：运行 plugin_manager install_bundle 安装")
  }
}

// ---------------------------------------------------------------- 报告
const ICON = { ok: "[ OK ]", warn: "[WARN]", fail: "[FAIL]" }

async function main() {
  checkBundle()
  checkPatch()
  await checkSkill()
  checkToolchain()
  checkProfile()

  const failed = results.filter((item) => item.level === "fail")
  const warned = results.filter((item) => item.level === "warn")

  if (JSON_OUT) {
    console.log(JSON.stringify({ root: ROOT, ok: failed.length === 0, results }, null, 2))
  } else {
    console.log(`dsh-agent-preset-notes 自检 @ ${ROOT}\n`)
    for (const item of results) {
      const detail = item.detail ? `\n         ${item.detail}` : ""
      console.log(`${ICON[item.level]} [${item.scope}] ${item.title}${detail}`)
    }
    console.log(`\n合计：${results.length} 项，失败 ${failed.length}，警告 ${warned.length}`)
    if (failed.length > 0) console.log("\n失败项必须修好后再安装；警告项不影响 bundle 装载，但会影响笔记质量。")
  }
  process.exitCode = failed.length === 0 ? 0 : 1
}

await main()
