#!/usr/bin/env node
// eval-notes.mjs — 对生成的 Obsidian 笔记做机器质检（对应 SKILL.md §7.7 自学可读性清单）。
//
// 用法：
//   node scripts/eval-notes.mjs <笔记文件或目录> [...更多路径] [--all] [--type=base|problems|recall]
//
// 检查分型：
//   base     基础笔记（默认：路径含 "01 基础笔记" 或 --all）：本节地图 / [!warning] /
//            折叠 callout 自测 / 例题梯度（模仿 / 补全 / 变式）
//   problems 题目集笔记（SKILL §7.9）：自动识别（含「## 题目索引」）或 --type 强制：
//            本节地图 / 题目索引 + [[#题目 跳转链接 / 四块 callout
//            （[!question] 题目 / [!success] 解答 / [!note] 解析 / [!tip] 答案）/ 一题多变
//   recall   记背清单（SKILL §7.3）：自动识别（路径含「记背」或含「## 自测卡」）：
//            自测卡区 / 答案折叠 / 条目出处链回 [[…]]
// 全部笔记（含记背清单，任何分型都检查）：
//   - 出现「🌐 网络补全」时必须有「## 来源与补全记录」与 [^wN] 脚注定义（标注三件套）
//   - 无残留 <!-- 待补
//   - frontmatter 存在且含 title:
//
// 退出码：全部通过 0；任一文件失败 1；用法错误 2。

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';

const argv = process.argv.slice(2);
const checkAll = argv.includes('--all');
const typeArg = argv.find(a => a.startsWith('--type='));
const forceType = typeArg ? typeArg.split('=')[1] : null;
const args = argv.filter(a => a !== '--all' && !a.startsWith('--type='));

if (args.length === 0 || (forceType && !['base', 'problems', 'recall'].includes(forceType))) {
  console.error('用法：node scripts/eval-notes.mjs <笔记文件或目录> [...] [--all] [--type=base|problems|recall]');
  process.exit(2);
}

function collectMd(p) {
  const st = statSync(p);
  if (st.isFile()) return p.endsWith('.md') ? [p] : [];
  const out = [];
  for (const name of readdirSync(p)) {
    const full = join(p, name);
    if (statSync(full).isDirectory()) {
      if (name === '99 附件' || name.startsWith('.') || name === 'node_modules') continue;
      out.push(...collectMd(full));
    } else if (name.endsWith('.md')) {
      out.push(full);
    }
  }
  return out;
}

function isBaseNote(path) {
  return checkAll || path.includes('01 基础笔记');
}

const baseChecks = [
  ['本节地图 callout', t => /\[!abstract\]\s*本节地图/.test(t)],
  ['常见误区 [!warning]', t => /\[!warning\]/.test(t)],
  ['自测答案折叠（callout 或 details）', t => /^> \[![^\]]+\]- .*答案/m.test(t) || /<details>\s*<summary>答案<\/summary>/.test(t)],
  ['例题梯度：模仿例', t => /模仿例/.test(t)],
  ['例题梯度：补全题', t => /补全题/.test(t)],
  ['例题梯度：变式', t => /变式/.test(t)],
];

const problemChecks = [
  ['本节地图 callout', t => /\[!abstract\]\s*本节地图/.test(t)],
  ['题目索引表', t => /##\s*题目索引/.test(t)],
  ['索引含 [[#题目 跳转链接', t => /\[\[#题目/.test(t)],
  ['题目块 [!question]', t => /\[!question\][-+]?\s*题目/.test(t)],
  ['解答块 [!success]', t => /\[!success\][-+]?\s*解答/.test(t)],
  ['解析块 [!note]', t => /\[!note\][-+]?\s*解析/.test(t)],
  ['答案块 [!tip]', t => /\[!tip\][-+]?\s*答案/.test(t)],
  ['一题多变/变式', t => /一题多变|变式/.test(t)],
];

const recallChecks = [
  ['自测卡区', t => /##\s*自测卡/.test(t)],
  ['自测卡答案折叠（callout 或 details）', t => /^> \[![^\]]+\]- .*答案/m.test(t) || /<details>\s*<summary>答案<\/summary>/.test(t)],
  ['条目出处链回基础笔记', t => /\[\[/.test(t)],
];

const commonChecks = [
  ['标注三件套：来源与补全记录', t =>
    !t.includes('🌐 网络补全') || /##\s*来源与补全记录/.test(t)],
  ['标注三件套：[^wN] 脚注定义', t =>
    !t.includes('🌐 网络补全') || /^\[\^w\d+\]:/m.test(t)],
  ['无残留 <!-- 待补', t => !t.includes('<!-- 待补')],
  ['frontmatter 含 title:', t => {
    if (!t.startsWith('---')) return false;
    const end = t.indexOf('\n---', 3);
    return end > 0 && /^title:/m.test(t.slice(0, end));
  }],
];

let filesTotal = 0, filesFailed = 0, checksFailed = 0;

for (const root of args) {
  if (!existsSync(root)) {
    console.error(`[FAIL] 路径不存在：${root}`);
    filesFailed++;
    continue;
  }
  const files = collectMd(root).filter(f => basename(f) !== '00 课程总览.md');
  if (files.length === 0) {
    console.log(`[SKIP] 没有可检查的 .md：${root}`);
    continue;
  }
  for (const file of files) {
    filesTotal++;
    const text = readFileSync(file, 'utf8').replace(/^﻿/, '');
    const profile = forceType
      ?? (/##\s*题目索引/.test(text) ? 'problems'
        : (file.includes('记背') || /##\s*自测卡/.test(text) ? 'recall' : 'base'));
    const label = profile === 'problems' ? '（题目集）' : profile === 'recall' ? '（记背清单）' : '';
    const typed = profile === 'problems'
      ? problemChecks
      : profile === 'recall'
        ? recallChecks
        : (isBaseNote(file) ? baseChecks : []);
    const checks = [...typed, ...commonChecks];
    const missing = checks.filter(([, fn]) => !fn(text)).map(([name]) => name);
    if (missing.length) {
      filesFailed++;
      checksFailed += missing.length;
      console.log(`[FAIL] ${file}${label}`);
      for (const m of missing) console.log(`       ✗ ${m}`);
    } else {
      console.log(`[ OK ] ${file}${label}`);
    }
  }
}

console.log(`\n合计：${filesTotal} 篇，失败 ${filesFailed} 篇 / ${checksFailed} 项`);
process.exit(filesFailed > 0 ? 1 : 0);
