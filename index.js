// dsh-agent-preset-notes: 这是一个 patch-only bundle。
// 它不注册任何 host 行，只通过 cordis.patch.yml 插入一条
// @deepseek-ai/dsh-agent-preset 行（id: preset-notes）。
//
// 预设自己的子行插件不在本文件里：技能注册器是 lib/skill.mjs，
// 由 cordis.patch.yml 中的 `notes-skill` 行以包名子路径
// `dsh-agent-preset-notes/skill.mjs` 引用（见 package.json 的 exports）。
//
// 保留本文件是为了让包在 profile 里可解析、可被 plugin_manager 识别为合法 bundle。
export const name = "dsh-agent-preset-notes";

export function apply() {
  // 没有运行时行为：预设的行都在 cordis.patch.yml 里声明。
}
