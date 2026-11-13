/**
 * notes-skill —— 把 bundle 内置的 courseware-notes 技能在预设挂载时注册进技能表。
 *
 * 为什么要这个模块：
 *   skill-filesystem 只扫描固定目录（<project>/.dsh/skills、$DSH_HOME/skills、~/.agents/skills…），
 *   而 bundle 被安装到 profile 的 node_modules 里，路径随机器变化。与其让用户把 SKILL.md
 *   手工复制到 $DSH_HOME/skills（工作区外写盘、要提权、还会与仓库版本漂移），
 *   不如在预设启动时从 bundle 自身目录读取 SKILL.md，注册成「运行时技能」。
 *
 * 作用域：本模块是预设里的子行，注册落在**该预设的作用域层**——只有这个预设的会话看得到，
 * 不污染其它预设，也不会在预设卸载后残留。
 *
 * 失败策略：任何异常都只记录警告并让预设继续启动；技能缺失时 persona 仍可独立工作，
 * 用户也可以运行 `node scripts/sync-skill.mjs` 把技能落到 $DSH_HOME/skills 兜底。
 *
 * @see https://…/ @deepseek-ai/dsh-skill  SkillRegistry#register
 */
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

export const name = "notes-skill"
export const inject = ["skills"]

/** bundle 内技能的绝对路径（随安装位置变化，运行时解析，不写死）。 */
const SKILL_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "skills", "courseware-notes")
const SKILL_FILE = join(SKILL_DIR, "SKILL.md")

/**
 * 解析 SKILL.md 的 YAML frontmatter。
 * 只支持本项目实际用到的标量写法（`key: value`，值可带引号），
 * 够用且不引入 yaml 依赖；遇到多行块标量会得到空值并报错，提醒作者改回单行。
 *
 * @param {string} text 文件内容
 * @returns {{ fields: Record<string, string>, body: string }}
 */
export function parseFrontmatter(text) {
  const normalized = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n")
  if (!normalized.startsWith("---\n")) {
    throw new Error("SKILL.md 缺少 YAML frontmatter：首行必须是 ---")
  }
  const end = normalized.indexOf("\n---", 3)
  if (end < 0) throw new Error("SKILL.md 的 YAML frontmatter 没有闭合的 --- 行")

  const header = normalized.slice(4, end)
  const body = normalized.slice(end + 4).replace(/^\n+/, "")

  /** @type {Record<string, string>} */
  const fields = {}
  for (const line of header.split("\n")) {
    const trimmed = line.trim()
    if (trimmed === "" || trimmed.startsWith("#")) continue
    const match = /^([A-Za-z][A-Za-z0-9_-]*):[ \t]*(.*)$/.exec(line)
    if (!match) continue
    const [, key, rawValue] = match
    let value = rawValue.trim()
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1)
    }
    fields[key] = value
  }
  return { fields, body }
}

/**
 * 从 bundle 读取技能，转成 skills.register() 需要的运行时技能对象。
 *
 * @param {string} [file] 覆盖技能文件路径（测试用）
 * @returns {{name: string, description: string, whenToUse?: string, content: string, provider: string, source: string, resourceBase: {kind: "directory", path: string}}}
 */
export function loadSkill(file = SKILL_FILE) {
  const { fields, body } = parseFrontmatter(readFileSync(file, "utf8"))

  const skillName = fields.name
  const description = fields.description
  if (!skillName) throw new Error(`${file} 缺少 frontmatter 字段 name`)
  if (!description) throw new Error(`${file} 缺少 frontmatter 字段 description`)
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(skillName)) {
    throw new Error(`技能名必须是 kebab-case（当前：${skillName}）`)
  }
  if (body.trim() === "") throw new Error(`${file} 的正文为空`)

  return {
    name: skillName,
    description,
    ...(fields.whenToUse ? { whenToUse: fields.whenToUse } : {}),
    content: body.trim(),
    provider: "runtime",
    source: "bundle:dsh-agent-preset-notes",
    resourceBase: { kind: "directory", path: dirname(file) },
  }
}

function warn(ctx, message, error) {
  const detail = error instanceof Error ? error.message : String(error)
  const line = `[notes-skill] ${message}${error ? `：${detail}` : ""}`
  try {
    if (typeof ctx?.logger?.warn === "function") ctx.logger.warn(line)
    else console.error(line)
  } catch {
    console.error(line)
  }
}

/**
 * 预设行入口。cordis 以 `apply(ctx, config)` 调用。
 * @param {import("cordis").Context} ctx
 */
export function apply(ctx) {
  let skill
  try {
    skill = loadSkill()
  } catch (error) {
    warn(ctx, "读取内置技能失败，已跳过注册（可运行 node scripts/sync-skill.mjs 兜底）", error)
    return
  }

  try {
    ctx.effect(
      function* registerCoursewareNotes() {
        yield ctx.skills.register(skill)
      },
      "notes-skill: register courseware-notes",
    )
  } catch (error) {
    warn(ctx, `注册技能 ${skill.name} 失败，预设继续启动`, error)
  }
}
