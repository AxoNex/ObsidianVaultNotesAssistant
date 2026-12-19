#!/usr/bin/env node
// eval-notes.mjs — 对生成的 Obsidian 笔记做机器质检（对应 SKILL.md §7.7 自学可读性清单）。
//
// 用法：
//   node scripts/eval-notes.mjs <笔记文件或目录> [...更多路径] [--all] [--type=base|problems|recall]
//
// 检查分型：
//   base     基础笔记（默认：路径含 "01 基础笔记" 或 --all）：本节地图 / [!warning] /
//            折叠 callout 自测 / 例题梯度（模仿 / 补全 / 变式）/
//            自测出题矩阵（SKILL §7.2.1）：题量 2–4、每题【题型·难度】、
//            概念/辨析 + 变式/迁移/综合 + 误区覆盖、难度分层与挑战折叠提示、
//            第 2 节起前章交错标记、答案关键步骤/依据、⚠ 隔天重做用法行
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

const SELF_TEST_TYPES = new Set(['概念', '辨析', '变式', '误区', '迁移', '综合']);
const SELF_TEST_LEVELS = new Set(['基础', '应用', '挑战']);

function selfTestSection(text) {
  const m = /^##\s*自测(?:题)?\s*$/m.exec(text);
  if (!m) return '';
  const rest = text.slice(m.index + m[0].length);
  const next = /^##\s+/m.exec(rest);
  return next ? rest.slice(0, next.index) : rest;
}

function parseSelfTest(text) {
  const section = selfTestSection(text);
  const items = section.split(/\r?\n/).filter(l => /^\d+\.\s/.test(l));
  const tags = items.map(l => {
    const m = /【([^】]+)】/.exec(l);
    if (!m) return null;
    const [type, level] = m[1].split(/[·・.]/).map(s => s.trim());
    return { type, level };
  });
  const validTags = items.length > 0
    && tags.every(t => t && SELF_TEST_TYPES.has(t.type) && SELF_TEST_LEVELS.has(t.level));
  return {
    section,
    items,
    types: tags.filter(Boolean).map(t => t.type),
    levels: tags.filter(Boolean).map(t => t.level),
    validTags,
  };
}

// 只有编号为 1.1（第一章第一节，整门课第一篇）可以不含前章交错题；其余编号笔记都要有。
function needsInterleave(file) {
  const m = /^(\d+)\.(\d+)\b/.exec(basename(file));
  return !!m && !(Number(m[1]) === 1 && Number(m[2]) === 1);
}

const baseChecks = [
  ['本节地图 callout', t => /\[!abstract\]\s*本节地图/.test(t)],
  ['常见误区 [!warning]', t => /\[!warning\]/.test(t)],
  ['自测答案折叠（callout 或 details）', t => /^> \[![^\]]+\]- .*答案/m.test(t) || /<details>\s*<summary>答案<\/summary>/.test(t)],
  ['例题梯度：模仿例', t => /模仿例/.test(t)],
  ['例题梯度：补全题', t => /补全题/.test(t)],
  ['例题梯度：变式', t => /变式/.test(t)],
  ['自测区存在（## 自测）', t => parseSelfTest(t).items.length > 0],
  ['自测题量 2–4 道', t => {
    const n = parseSelfTest(t).items.length;
    return n >= 2 && n <= 4;
  }],
  ['自测每题标合法【题型·难度】', t => parseSelfTest(t).validTags],
  ['自测覆盖概念或辨析题', t => {
    const { types } = parseSelfTest(t);
    return types.some(x => x === '概念' || x === '辨析');
  }],
  ['自测覆盖变式/迁移/综合题', t => {
    const { types } = parseSelfTest(t);
    return types.some(x => x === '变式' || x === '迁移' || x === '综合');
  }],
  ['自测含误区纠错题', t => parseSelfTest(t).types.includes('误区')],
  ['自测难度含基础 + 应用/挑战', t => {
    const { levels } = parseSelfTest(t);
    return levels.includes('基础') && levels.some(x => x === '应用' || x === '挑战');
  }],
  ['挑战题配默认折叠提示（[!tip]- 提示）', t => {
    const { section, levels } = parseSelfTest(t);
    return !levels.includes('挑战') || /^> \[!tip\]-\s*提示/m.test(section);
  }],
  ['第 2 节起含（前章交错）题', (t, f) => {
    if (!needsInterleave(f)) return true;
    return parseSelfTest(t).items.some(l => l.includes('前章交错'));
  }],
  ['自测答案含关键步骤与依据', t => {
    const { section } = parseSelfTest(t);
    return /^> \[!success\][-+]?\s*答案/m.test(section)
      && section.includes('关键步骤') && section.includes('依据');
  }],
  ['误区题答案含错在/正确理解', t => {
    const { section, types } = parseSelfTest(t);
    return !types.includes('误区') || (section.includes('错在') && section.includes('正确理解'));
  }],
  ['自测区含错题标 ⚠ 隔天重做用法', t => {
    const { section } = parseSelfTest(t);
    return section.includes('隔天重做') && section.includes('⚠');
  }],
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
    const missing = checks.filter(([, fn]) => !fn(text, file)).map(([name]) => name);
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
