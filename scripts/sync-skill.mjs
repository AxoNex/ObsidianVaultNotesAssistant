#!/usr/bin/env node
/**
 * sync-skill.mjs —— 把仓库里的 courseware-notes 技能（核心 SKILL.md + references 模块）
 * 同步到 $DSH_HOME/skills（可选兜底）。
 *
 * 正常安装不需要这一步：预设里的 lib/skill.mjs 会在启动时把技能注册成运行时技能，
 * resourceBase 指向仓库里的技能目录，模块可被按需 read。只有以下情况才需要：
 *   - 想在**其它预设**（standard 等）的会话里也用这个技能；
 *   - 怀疑运行时注册没生效，需要一个文件系统兜底的副本。
 *
 * 注意：这一步会写入工作区之外的目录（$DSH_HOME/skills），
 * 在 DSH 的 workspace-write 沙箱里需要显式提权（danger-full-access）或在终端里手动运行。
 *
 *   node scripts/sync-skill.mjs           # 复制/覆盖整个技能目录
 *   node scripts/sync-skill.mjs --check   # 只检查是否一致（不一致退出码 1）
 *   node scripts/sync-skill.mjs --remove  # 删除全局副本
 */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs"
import { dirname, join, relative, sep } from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..")
const SOURCE_DIR = join(ROOT, "skills", "courseware-notes")
const SOURCE = join(SOURCE_DIR, "SKILL.md")
const DSH_HOME = process.env.DSH_HOME || join(process.env.USERPROFILE ?? process.env.HOME ?? "", ".dsh")
const TARGET_DIR = join(DSH_HOME, "skills", "courseware-notes")

const mode = process.argv.includes("--remove") ? "remove" : process.argv.includes("--check") ? "check" : "sync"

if (!existsSync(SOURCE)) {
  console.error(`源文件不存在：${SOURCE}`)
  process.exit(1)
}

function listFiles(dir, base = dir) {
  const out = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...listFiles(full, base))
    else out.push(relative(base, full).split(sep).join("/"))
  }
  return out.sort()
}

if (mode === "remove") {
  if (!existsSync(TARGET_DIR)) {
    console.log(`全局副本本就不存在：${TARGET_DIR}`)
    process.exit(0)
  }
  rmSync(TARGET_DIR, { recursive: true, force: true })
  console.log(`已删除：${TARGET_DIR}`)
  process.exit(0)
}

if (mode === "check") {
  if (!existsSync(TARGET_DIR)) {
    console.log(`未安装全局副本（正常）：${TARGET_DIR}`)
    process.exit(0)
  }
  const sourceFiles = listFiles(SOURCE_DIR)
  const targetFiles = listFiles(TARGET_DIR)
  const missing = sourceFiles.filter(f => !targetFiles.includes(f))
  const extra = targetFiles.filter(f => !sourceFiles.includes(f))
  const changed = sourceFiles.filter(f => {
    if (!targetFiles.includes(f)) return false
    return readFileSync(join(SOURCE_DIR, f), "utf8") !== readFileSync(join(TARGET_DIR, f), "utf8")
  })
  if (missing.length === 0 && extra.length === 0 && changed.length === 0) {
    console.log(`一致（${sourceFiles.length} 个文件）：${TARGET_DIR}`)
    process.exit(0)
  }
  console.log(`不一致，请运行 node scripts/sync-skill.mjs：${TARGET_DIR}`)
  if (missing.length) console.log(`  缺少：${missing.join(", ")}`)
  if (changed.length) console.log(`  内容不同：${changed.join(", ")}`)
  if (extra.length) console.log(`  多余：${extra.join(", ")}`)
  process.exit(1)
}

try {
  mkdirSync(dirname(TARGET_DIR), { recursive: true })
  rmSync(TARGET_DIR, { recursive: true, force: true })
  cpSync(SOURCE_DIR, TARGET_DIR, { recursive: true })
  const files = listFiles(TARGET_DIR)
  console.log(`已同步：${SOURCE_DIR}\n      → ${TARGET_DIR}（${files.length} 个文件）`)
  console.log("提示：这是可选兜底副本，仓库仍是唯一事实来源；改完技能（含 references）记得重新运行本脚本。")
} catch (error) {
  console.error(`同步失败（可能需要提权写入 ${DSH_HOME}）：${error?.message ?? error}`)
  process.exit(1)
}
