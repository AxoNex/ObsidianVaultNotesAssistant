#!/usr/bin/env node
// migrate-notes.mjs — 为现有 Vault 笔记补齐 frontmatter 的 spec_version 规范标记（零依赖）。
//
// 用法：
//   node scripts/migrate-notes.mjs <Vault 或笔记目录> [--write] [--spec=1.5] [--report=<json 文件>]
//
// 默认只预览，不改文件；加 --write 才写入。处理五类笔记（基础笔记/记背清单/题目集/实验实操/课程总览），
// 跳过 99 附件/。已有 spec_version 的文件不动。
// 缺 frontmatter 的旧笔记会补一个最小 frontmatter：title（取首个一级标题或文件名）、type、spec_version。
// 退出码：成功 0；用法错误 2。

import {
  readFileSync, readdirSync, statSync, existsSync, writeFileSync, mkdirSync,
} from "node:fs";
import { join, basename, dirname, resolve } from "node:path";

const argv = process.argv.slice(2);
const WRITE = argv.includes("--write");
const specArg = argv.find(a => a.startsWith("--spec="));
const reportArg = argv.find(a => a.startsWith("--report="));
const SPEC = specArg ? specArg.slice("--spec=".length) : "1.5";
const args = argv.filter(a => a !== "--write"
  && !a.startsWith("--spec=") && !a.startsWith("--report="));

if (args.length === 0 || !SPEC) {
  console.error("用法：node scripts/migrate-notes.mjs <Vault 或笔记目录> [...] [--write] [--spec=1.5] [--report=<json文件>]");
  process.exit(2);
}

function collectMd(p) {
  const st = statSync(p);
  if (st.isFile()) return p.endsWith(".md") ? [p] : [];
  const out = [];
  for (const name of readdirSync(p)) {
    const full = join(p, name);
    if (statSync(full).isDirectory()) {
      if (name === "99 附件" || name.startsWith(".") || name === "node_modules") continue;
      out.push(...collectMd(full));
    } else if (name.endsWith(".md")) {
      out.push(full);
    }
  }
  return out;
}

function inferType(file, text) {
  if (basename(file) === "00 课程总览.md") return "overview";
  if (/##\s*题目索引/.test(text) || file.includes("题目集")) return "problems";
  if (file.includes("记背") || /##\s*自测卡/.test(text)) return "recall";
  if (/^##\s*操作步骤/m.test(text)) return "lab";
  if (file.includes("基础笔记")) return "base";
  return null;
}

const results = [];
const summary = { scanned: 0, already: 0, added: 0, skipped: 0, files: results };

for (const root of args) {
  if (!existsSync(root)) {
    console.error(`[ERROR] 路径不存在：${root}`);
    process.exit(2);
  }
  for (const file of collectMd(root)) {
    summary.scanned++;
    const raw = readFileSync(file, "utf8");
    const text = raw.replace(/^﻿/, "");
    const type = inferType(file, text);
    if (!type) {
      summary.skipped++;
      results.push({ file, type: null, status: "skipped", reason: "未识别为五类笔记" });
      continue;
    }
    const fm = /^---\r?\n([\s\S]*?)\r?\n---(\r?\n|$)/.exec(text);
    if (fm) {
      if (/^spec_version\s*:\s*["']?[^"'\s]+/m.test(fm[1])) {
        summary.already++;
        results.push({ file, type, status: "already" });
        continue;
      }
      const body = fm[1].endsWith("\n") ? fm[1].slice(0, -1) : fm[1];
      const newText = `---\n${body}\nspec_version: "${SPEC}"\n---${fm[2]}${text.slice(fm[0].length)}`;
      if (WRITE) writeFileSync(file, newText, "utf8");
      summary.added++;
      results.push({ file, type, status: WRITE ? "added" : "would-add" });
    } else {
      const heading = /^#\s+(.+)$/m.exec(text);
      const title = heading ? heading[1].trim() : basename(file).replace(/\.md$/i, "");
      const newText = `---\ntitle: ${JSON.stringify(title)}\ntype: ${type}\nspec_version: "${SPEC}"\n---\n${text}`;
      if (WRITE) writeFileSync(file, newText, "utf8");
      summary.added++;
      results.push({ file, type, status: WRITE ? "added" : "would-add" });
    }
  }
}

for (const r of results) {
  if (r.status === "skipped") continue;
  const mark = r.status === "already" ? "[SKIP]" : r.status === "added" ? "[ OK ]" : "[PLAN]";
  console.log(`${mark} ${r.file}（${r.type}，${r.status}）`);
}
console.log(`\n扫描 ${summary.scanned} 篇：已有标记 ${summary.already}，新建 ${summary.added}，跳过 ${summary.skipped}${WRITE ? "" : "（预览，加 --write 写入）"}`);

if (reportArg) {
  const reportPath = resolve(reportArg.slice("--report=".length));
  mkdirSync(dirname(reportPath), { recursive: true });
  writeFileSync(reportPath, JSON.stringify({ specVersion: SPEC, write: WRITE, ...summary }, null, 2), "utf8");
}
