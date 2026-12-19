#!/usr/bin/env node
// eval-notes.mjs — 对生成的 Obsidian 笔记做机器质检（对应技能 eval 模块的验收清单）。
//
// 用法：
//   node scripts/eval-notes.mjs <笔记文件或目录> [...更多路径] [--all]
//     [--type=base|problems|recall|lab|overview] [--vault=<Obsidian Vault 根目录>] [--report=<json 文件>]
//
// 检查分型：
//   base     基础笔记（默认：路径含 "01 基础笔记" 或 --all；--type=base 强制运行）
//   problems 题目集笔记（含「## 题目索引」或 --type=problems）
//   recall   记背清单（路径含「记背」或含「## 自测卡」）
//   lab      实验/实操（含「## 操作步骤」）
//   overview 课程总览（文件名「00 课程总览.md」）
// 通用检查：标注三件套（网络补全 callout 含原文缺口/补什么/来源、来源记录含用于补全）、无待补、frontmatter 含 title/type/spec_version、
//           脚注引用/定义配对、Markdown 表格分隔行与列数一致、wikilink 本文件标题目标有效；
//           指定 --vault 时同时校验跨文件 wikilink、标题与附件文件存在。
//           基础笔记/总览另检查本节地图与课程信息中的写作梯度。
// 退出码：全部通过 0；任一文件失败 1；用法错误 2。

import { readFileSync, readdirSync, statSync, existsSync, writeFileSync } from 'node:fs';
import { join, basename, resolve, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let EXPECTED_SPEC_VERSION = '';
try {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  EXPECTED_SPEC_VERSION = String(pkg.version || '').split('.').slice(0, 2).join('.');
} catch {
  EXPECTED_SPEC_VERSION = '';
}

const argv = process.argv.slice(2);
const checkAll = argv.includes('--all');
const typeArg = argv.find(a => a.startsWith('--type='));
const vaultArg = argv.find(a => a.startsWith('--vault='));
const reportArg = argv.find(a => a.startsWith('--report='));
const forceType = typeArg ? typeArg.split('=')[1] : null;
const vaultRoot = vaultArg ? resolve(vaultArg.slice('--vault='.length)) : null;
const args = argv.filter(a => a !== '--all'
  && !a.startsWith('--type=') && !a.startsWith('--vault=') && !a.startsWith('--report='));

const TYPES = ['base', 'problems', 'recall', 'lab', 'overview'];
if (args.length === 0 || (forceType && !TYPES.includes(forceType))) {
  console.error('用法：node scripts/eval-notes.mjs <笔记文件或目录> [...] [--all] [--type=base|problems|recall|lab|overview] [--vault=<Vault根目录>] [--report=<json文件>]');
  process.exit(2);
}
if (vaultRoot && !existsSync(vaultRoot)) {
  console.error(`--vault 指定的目录不存在：${vaultRoot}`);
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

function collectAllFiles(p, out = []) {
  for (const name of readdirSync(p)) {
    const full = join(p, name);
    if (statSync(full).isDirectory()) {
      if (name.startsWith('.') || name === 'node_modules') continue;
      collectAllFiles(full, out);
    } else {
      out.push(full);
    }
  }
  return out;
}

// --vault：建立所有文件与 md 笔记的索引，支持跨文件链接、标题和附件存在检查。
const vaultAnyIndex = new Map();
if (vaultRoot) {
  for (const full of collectAllFiles(vaultRoot)) {
    const rel = relative(vaultRoot, full).replaceAll('\\', '/');
    const base = rel.split('/').pop();
    const relNoExt = rel.replace(/\.md$/i, '');
    const baseNoExt = base.replace(/\.md$/i, '');
    for (const key of [rel, relNoExt, base, baseNoExt]) {
      if (key && !vaultAnyIndex.has(key)) vaultAnyIndex.set(key, full);
    }
  }
}

function findVaultTarget(filePart) {
  const p = filePart.replaceAll('\\', '/').replace(/^\.\//, '');
  const base = p.split('/').pop();
  return vaultAnyIndex.get(p) || vaultAnyIndex.get(`${p}.md`)
    || vaultAnyIndex.get(base) || vaultAnyIndex.get(base.replace(/\.md$/i, '')) || null;
}

function isBaseNote(path) {
  return checkAll || path.includes('01 基础笔记');
}

const SELF_TEST_TYPES = new Set(['概念', '辨析', '变式', '误区', '迁移', '综合']);
const SELF_TEST_LEVELS = new Set(['基础', '应用', '挑战']);
const LEVEL_RANK = { 基础: 0, 应用: 1, 挑战: 2 };
const SPACING_MARK = (t) => ['D+1', 'D+7', 'D+30'].every(x => t.includes(x)) && t.includes('⚠');

function withoutCode(text) {
  return text.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
}

function frontmatterText(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  return m ? m[1] : '';
}

function frontmatterValue(text, key) {
  const m = new RegExp(`^${key}\\s*:\\s*(.*)$`, 'm').exec(frontmatterText(text));
  return m ? m[1].trim().replace(/^['"]|['"]$/g, '') : '';
}

function sectionAfter(text, heading) {
  const re = new RegExp(`^##\\s*${heading}[^\\n]*$`, 'm');
  const m = re.exec(text);
  if (!m) return '';
  const rest = text.slice(m.index + m[0].length);
  const next = /^##\s+/m.exec(rest);
  return next ? rest.slice(0, next.index) : rest;
}

function sectionMatching(text, pattern) {
  const re = new RegExp(`^##\\s*${pattern}[^\\n]*$`, 'm');
  const m = re.exec(text);
  if (!m) return '';
  const rest = text.slice(m.index + m[0].length);
  const next = /^##\s+/m.exec(rest);
  return next ? rest.slice(0, next.index) : rest;
}

function footnoteNames(text) {
  const clean = withoutCode(text);
  const defs = [...clean.matchAll(/^\[\^([^\]]+)\]:/gm)].map(m => m[1]);
  const refs = [...clean.matchAll(/\[\^([^\]]+)\](?!:)/g)].map(m => m[1]);
  return { refs, defs };
}

function footnotesOk(text) {
  const { refs, defs } = footnoteNames(text);
  const r = new Set(refs), d = new Set(defs);
  if (r.size !== d.size || [...r].some(x => !d.has(x)) || [...d].some(x => !r.has(x))) return false;
  if (text.includes('🌐 网络补全') && !refs.some(x => x.startsWith('w'))) return false;
  return true;
}

function networkCalloutsOk(text) {
  if (!text.includes('🌐 网络补全')) return true;
  const re = /^\s*> \[!info\][^\n]*🌐 网络补全[^\n]*\r?\n((?:^\s*>.*\r?\n?)*)/gm;
  const blocks = [...text.matchAll(re)].map(m => m[0]);
  if (blocks.length === 0) return false;
  return blocks.every(block => /原文缺口\s*[:：]\s*\S/.test(block)
    && /补什么\s*[:：]\s*\S/.test(block)
    && /来源\s*[:：]\s*\S/.test(block));
}

function networkSourceRecordOk(text) {
  if (!text.includes('🌐 网络补全')) return true;
  return /用于补全/.test(sectionMatching(text, '来源与补全记录'));
}

function selfTestSection(text) {
  const m = /^##\s*自测(?:题)?(?:\s*\/\s*复盘)?\s*$/m.exec(text);
  if (!m) return '';
  const rest = text.slice(m.index + m[0].length);
  const next = /^##\s+/m.exec(rest);
  return next ? rest.slice(0, next.index) : rest;
}

// 把一段引用块按行剥掉前导缩进和一层 >，便于解析 callout 内编号答案
function stripQuote(line) {
  return line.replace(/^\s*>\s?/, '');
}

function parseSelfTest(text) {
  const section = selfTestSection(text);
  const lines = section.split(/\r?\n/);
  const items = [];
  for (let i = 0; i < lines.length; i++) {
    const q = /^(\d+)\.\s+(.*)$/.exec(lines[i]);
    if (!q) continue;
    let end = i + 1;
    while (end < lines.length && !/^\d+\.\s+/.test(lines[end])) end++;
    const block = lines.slice(i, end).join('\n');
    const tagMatch = /【([^】]+)】/.exec(q[2]);
    let type = null, level = null;
    if (tagMatch) {
      const parts = tagMatch[1].split(/[·・.]/).map(s => s.trim());
      type = parts[0]; level = parts[1];
    }
    items.push({ num: q[1], text: q[2], block, type, level });
  }

  // 解析答案 callout：支持一个总 callout 内编号答案，或每题一个无编号 callout
  const answers = new Map();
  for (let i = 0; i < lines.length; i++) {
    if (!/^\s*> \[!success\][-+]?\s*答案/.test(lines[i])) continue;
    const region = [];
    let j = i;
    while (j < lines.length && /^\s*>/.test(lines[j])) {
      region.push(stripQuote(lines[j]));
      j++;
    }
    i = j;
    const numbered = [];
    let current = null;
    for (const line of region) {
      const m = /^(\d+)\.\s+(.*)$/.exec(line.trim());
      if (m) {
        current = m[1];
        answers.set(current, m[2]);
        numbered.push(current);
      } else if (current && line.trim()) {
        answers.set(current, `${answers.get(current)} ${line.trim()}`);
      }
    }
    if (numbered.length === 0) {
      // 无编号：归属到最近一个已出现的题目（通常每题一个 callout）
      const before = lines.slice(0, i).findLastIndex(l => /^\d+\.\s+/.test(l));
      if (before >= 0) {
        const num = /^(\d+)\./.exec(lines[before])[1];
        const body = region.slice(1).join(' ').trim();
        if (body) answers.set(num, body);
      }
    }
  }

  const tagsOk = items.length > 0 && items.every(it => it.type && it.level
    && SELF_TEST_TYPES.has(it.type) && SELF_TEST_LEVELS.has(it.level));
  const types = items.map(it => it.type).filter(Boolean);
  const levels = items.map(it => it.level).filter(Boolean);
  const allAnswered = items.length > 0 && items.every(it => {
    const ans = answers.get(it.num) || '';
    if (!ans) return false;
    if (it.type === '误区') return ans.includes('错在') && ans.includes('正确理解');
    return ans.includes('关键步骤') && ans.includes('依据');
  });
  const levelsOrdered = tagsOk && levels.every((lv, idx) => idx === 0 || LEVEL_RANK[lv] >= LEVEL_RANK[levels[idx - 1]]);
  const challenges = items.filter(it => it.level === '挑战');
  const challengeTips = challenges.length === 0 || challenges.every(it =>
    /\[!tip\]-\s*提示/.test(it.block));
  const interleaveItems = items.filter(it => it.text.includes('前章交错'));
  const interleavedLinked = interleaveItems.length > 0 && interleaveItems.every(it => /\[\[[^\]]+\]\]/.test(it.block));
  const warningBlock = /^> \[!warning\][^\n]*常见误区[^\n]*\n((?:^>.*\r?\n?)*)/m.exec(text);
  const misconceptionItems = items.filter(it => it.type === '误区');
  const warningCount = warningBlock
    ? warningBlock[0].split(/\r?\n/).slice(1).filter(l => /^\s*>\s*[-*]\s+/.test(l)).length
    : 0;
  const misconceptionCited = misconceptionItems.length === 0 || misconceptionItems.every(it => {
    const m = /取自本节常见误区第\s*(\d+)\s*条/.exec(it.block);
    return !!m && !!warningBlock && Number(m[1]) >= 1 && (warningCount === 0 || Number(m[1]) <= warningCount);
  });
  const answerSubstantive = items.length > 0 && items.every(it => {
    const ans = (answers.get(it.num) || '').trim();
    return ans.length >= 20 && !/依据\s*[:：]\s*(见上|同上|略|见页)/.test(ans);
  });
  const highLevel = items.some(it => ['迁移', '综合'].includes(it.type) || it.level === '挑战');
  const hasAdvancePath = /\[!tip\][-+]?\s*进阶路径/.test(section);
  const advancePathOk = hasAdvancePath && section.includes('预检') && (highLevel
    ? (section.includes('迁移') || section.includes('综合') || section.includes('挑战'))
      && (section.includes('跳过') || section.includes('直接做'))
    : /没有|无此|改从|改为/.test(section) && (section.includes('变式') || section.includes('应用')));
  const learningTip = /\[!tip\][-+]?\s*学习建议/.test(section);

  return {
    section, items, answers, types, levels, validTags: tagsOk,
    allAnswered, levelsOrdered, challengeTips, interleaveItems, interleavedLinked,
    misconceptionCited, answerSubstantive, advancePathOk, learningTip,
  };
}

function variantAxisSection(text) {
  const m = /^###\s*变异轴清单[^\n]*$/m.exec(text);
  if (!m) return '';
  const rest = text.slice(m.index + m[0].length);
  const next = /^#{2,3}\s+/m.exec(rest);
  return next ? rest.slice(0, next.index) : rest;
}

function variantAxisOk(text) {
  const sec = variantAxisSection(text);
  if (!sec) return false;
  const lines = sec.split(/\r?\n/).filter(l => /^\s*\|/.test(l));
  if (lines.length < 3) return false;
  const header = lines[0];
  if (!(header.includes('核心概念') && header.includes('变异轴') && header.includes('覆盖'))) return false;
  const rows = lines.slice(2).map(l => l.split('|').map(c => c.trim()).filter(Boolean));
  if (rows.length === 0) return false;
  return rows.every(cells => cells.length >= 3 && /例|自测|题|练习/.test(cells[2]));
}

function parseRecallCards(text) {
  const section = sectionAfter(text, '自测卡');
  const lines = section.split(/\r?\n/);
  const cards = [];
  let cur = null;
  for (const line of lines) {
    const q = /^(\d+)\.\s+(.*)$/.exec(line);
    if (q) {
      cur = { num: q[1], text: q[2], lines: [line] };
      cards.push(cur);
    } else if (cur) {
      cur.lines.push(line);
    }
  }
  const parsed = cards.map(c => {
    const block = c.lines.join('\n');
    const lines = block.split(/\r?\n/);
    const start = lines.findIndex(l => /^\s*> \[!success\][-+]?\s*答案/.test(l));
    const answerBody = start >= 0
      ? lines.slice(start + 1).map(stripQuote).join(' ').trim()
      : '';
    return {
      ...c,
      block,
      hasFold: /^\s*> \[!success\]-\s*答案/m.test(block),
      hasBasis: /依据|出处/.test(answerBody) && /\[\[[^\]]+\]\]/.test(answerBody),
    };
  });
  return {
    section,
    cards: parsed,
    allCardFold: parsed.length > 0 && parsed.every(c => c.hasFold),
    allCardBasis: parsed.length > 0 && parsed.every(c => c.hasBasis),
    hasConfused: parsed.some(c => c.block.includes('易混') || c.block.includes('辨析')),
    hasScenario: parsed.some(c => c.block.includes('情境')),
  };
}

function recallEntryCount(text) {
  return recallEntryNames(text).length;
}

function recallEntryNames(text) {
  const lines = withoutCode(text).split(/\r?\n/);
  const entryHeading = /^##\s*(公式速查|常用结论|解题套路|常见陷阱|名言名句|时间线|人物与作品|术语对照)/;
  let inEntrySection = false;
  let tableRows = [];
  const names = [];
  const flush = () => {
    if (tableRows.length >= 3 && isSeparatorRow(tableRows[1])) {
      for (const row of tableRows.slice(2)) {
        const name = (splitTableRow(row)[0] || '').replace(/\*\*/g, '').trim();
        if (name) names.push(name);
      }
    }
    tableRows = [];
  };
  for (const line of lines) {
    if (/^##\s+/.test(line)) {
      flush();
      inEntrySection = entryHeading.test(line);
      continue;
    }
    if (!inEntrySection) continue;
    if (/^\s*\|/.test(line)) {
      tableRows.push(line);
    } else {
      flush();
      const bullet = /^-\s+(.+)$/.exec(line);
      if (bullet) {
        const name = bullet[1]
          .replace(/（[^）]*）\s*$/, '')
          .replace(/\([^)]*\)\s*$/, '')
          .trim();
        if (name) names.push(name);
      }
    }
  }
  flush();
  return names;
}

function normalizeCardText(s) {
  return String(s).replace(/\$[^$]*\$/g, '').replace(/[\s*_`~[\]（）().,，。;；:：]/g, '').toLowerCase();
}

function recallCardsCoverEntries(text) {
  const names = recallEntryNames(text);
  const cards = parseRecallCards(text).cards;
  if (names.length === 0 || cards.length === 0) return false;
  return names.every(name => {
    const key = normalizeCardText(name);
    return cards.some(card => normalizeCardText(card.block).includes(key));
  });
}

function recallCardsShuffled(text) {
  const names = recallEntryNames(text);
  if (names.length < 2) return true;
  const cards = parseRecallCards(text).cards;
  const seq = [];
  for (const card of cards) {
    const n = normalizeCardText(card.block);
    const idx = names.findIndex(name => n.includes(normalizeCardText(name)));
    if (idx >= 0) seq.push(idx);
  }
  if (seq.length < 2) return false;
  return !seq.every((v, i) => i === 0 || v >= seq[i - 1]);
}

function splitTableRow(line) {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|')) s = s.slice(0, -1);
  return s.split(/(?<!\\)\|/).map(c => c.trim());
}

function isSeparatorRow(line) {
  const cells = splitTableRow(line);
  return cells.length > 0 && cells.every(c => /^:?-{3,}:?$/.test(c));
}

function tableStructureOk(text) {
  const lines = withoutCode(text).split(/\r?\n/);
  for (let i = 0; i < lines.length;) {
    if (!/^\s*\|/.test(lines[i])) {
      i++;
      continue;
    }
    const table = [];
    while (i < lines.length && /^\s*\|/.test(lines[i])) table.push(lines[i++]);
    const headerCells = splitTableRow(table[0]);
    if (headerCells.length < 1 || table.length < 2) return false;
    if (!isSeparatorRow(table[1])) return false;
    if (splitTableRow(table[1]).length !== headerCells.length) return false;
    for (let r = 2; r < table.length; r++) {
      if (splitTableRow(table[r]).length !== headerCells.length) return false;
    }
  }
  return true;
}

function headingsOf(text) {
  const set = new Set();
  for (const line of withoutCode(text).split(/\r?\n/)) {
    const m = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (m) set.add(m[1].trim());
  }
  return set;
}

function linkTargetsOk(text, file) {
  const clean = withoutCode(text);
  const links = [...clean.matchAll(/!?\[\[([^\[\]]+)\]\]/g)].map(m => m[1]);
  for (const raw of links) {
    const target = raw.split('|')[0].trim();
    if (!target) continue;
    const [filePartRaw, ...rest] = target.split('#');
    const filePart = filePartRaw.trim();
    const headingPart = rest.length ? rest[0].trim() : '';
    let targetText = null;
    if (!filePart) {
      targetText = clean;
    } else if (filePart.startsWith('^')) {
      continue;
    } else {
      if (!vaultRoot) continue; // 没有 Vault 索引时只检查本文件标题
      const found = findVaultTarget(filePart);
      if (!found) return false;
      if (found.toLowerCase().endsWith('.md')) {
        targetText = withoutCode(readFileSync(found, 'utf8'));
      } else if (headingPart) {
        return false;
      } else {
        continue;
      }
    }
    if (headingPart && !headingPart.startsWith('^')) {
      if (!headingsOf(targetText ?? clean).has(headingPart)) return false;
    }
  }
  return true;
}

// 只有编号为 1.1（第一章第一节，整门课第一篇）可以不含前章交错题；其余编号笔记都要有。
function needsInterleave(file) {
  const m = /^(\d+)\.(\d+)\b/.exec(basename(file));
  return !!m && !(Number(m[1]) === 1 && Number(m[2]) === 1);
}

const abstractBlock = t => {
  const m = /^> \[!abstract\]\s*本节地图[^\n]*\n((?:^>.*\r?\n?)*)/m.exec(t);
  return m ? m[0] : '';
};

const baseChecks = [
  ['本节地图 callout', t => /\[!abstract\]\s*本节地图/.test(t)],
  ['本节地图含写作梯度（简明/标准/深入或自定义）', t => /写作梯度\s*[:：]\s*\S+/.test(abstractBlock(t))],
  ['本节地图含先备或链接', t => {
    const block = abstractBlock(t);
    return !!block && /先备|\[\[/.test(block);
  }],
  ['正例与非例对比', t => /正例/.test(t) && /非例/.test(t)],
  ['常见误区 [!warning]', t => /\[!warning\]/.test(t)],
  ['变异轴清单（核心概念/关键变异轴/覆盖位置，每行有覆盖）', t => variantAxisOk(t)],
  ['自测答案默认收起（[!success]- 答案 callout）', t => /^\s*> \[!success\]-\s*答案/m.test(parseSelfTest(t).section)],
  ['例题梯度：模仿例', t => /模仿例/.test(t)],
  ['例题梯度：补全题', t => /补全题/.test(t)],
  ['例题梯度：变式', t => /变式/.test(t)],
  ['例题标关键步骤或子目标', t => /关键步骤|子目标/.test(t)],
  ['变式标「变在哪」', t => /变在哪/.test(t)],
  ['说明适用条件或何时用', t => /适用条件|应用条件|何时用|什么时候用/.test(t)],
  ['自测区存在（## 自测）', t => parseSelfTest(t).items.length > 0],
  ['自测题量 3–4 道', t => {
    const n = parseSelfTest(t).items.length;
    return n >= 3 && n <= 4;
  }],
  ['自测每题标合法【题型·难度】', t => parseSelfTest(t).validTags],
  ['自测题按难度从低到高排序', t => parseSelfTest(t).levelsOrdered],
  ['自测覆盖概念或辨析题', t => parseSelfTest(t).types.some(x => x === '概念' || x === '辨析')],
  ['自测覆盖变式/迁移/综合题', t => parseSelfTest(t).types.some(x => x === '变式' || x === '迁移' || x === '综合')],
  ['自测含误区纠错题', t => parseSelfTest(t).types.includes('误区')],
  ['自测难度含基础 + 应用/挑战', t => {
    const { levels } = parseSelfTest(t);
    return levels.includes('基础') && levels.some(x => x === '应用' || x === '挑战');
  }],
  ['挑战题 ≤1 且该题配默认折叠提示（[!tip]- 提示）', t => {
    const p = parseSelfTest(t);
    return p.levels.filter(x => x === '挑战').length <= 1 && p.challengeTips;
  }],
  ['第 2 节起含（前章交错）题并链回旧笔记', (t, f) => {
    if (!needsInterleave(f)) return true;
    const p = parseSelfTest(t);
    return p.interleaveItems.length > 0 && p.interleavedLinked;
  }],
  ['自测逐题有独立答案且含关键步骤/依据（误区题含错在/正确理解）', t => parseSelfTest(t).allAnswered],
  ['自测答案有实质内容（非“见上/略”）', t => parseSelfTest(t).answerSubstantive],
  ['误区题注明来源常见误区且本节有 [!warning]', t => parseSelfTest(t).misconceptionCited],
  ['自测区含进阶路径且与题单条件一致', t => parseSelfTest(t).advancePathOk],
  ['自测区含学习建议（[!tip] 学习建议）', t => parseSelfTest(t).learningTip],
  ['学习建议含验证学会/长期保持与日历提醒', t => {
    const sec = parseSelfTest(t).section;
    return parseSelfTest(t).learningTip && /验证学会|真正学会|长期保持|主动回忆|合上笔记|能否独立/.test(sec) && /日历|提醒/.test(sec);
  }],
  ['自测区含错题标 ⚠ 与 D+1/D+7/D+30 用法', t => SPACING_MARK(parseSelfTest(t).section)],
];

const problemChecks = [
  ['本节地图 callout', t => /\[!abstract\]\s*本节地图/.test(t)],
  ['题目索引表', t => /##\s*题目索引/.test(t)],
  ['索引含跳转链接 [[#题目', t => /\[\[#题目/.test(t)],
  ['索引含考点/难度/易错列', t => {
    const m = /##\s*题目索引[\s\S]*?(?=\n##\s|$)/.exec(t);
    const idx = m ? m[0] : '';
    return /考点/.test(idx) && /难度/.test(idx) && /易错/.test(idx);
  }],
  ['题目块 [!question]', t => /\[!question\][-+]?\s*题目/.test(t)],
  ['解答块 [!success]', t => /\[!success\][-+]?\s*解答/.test(t)],
  ['解析块 [!note]', t => /\[!note\][-+]?\s*解析/.test(t)],
  ['答案块 [!tip]', t => /\[!tip\][-+]?\s*答案/.test(t)],
  ['解答含步骤依据', t => {
    const blocks = [...t.matchAll(/^\s*> \[!success\][-+]?\s*解答[^\n]*\n((?:^\s*>.*\r?\n?)*)/gm)]
      .map(m => m[0]).join('\n');
    return blocks.length > 0 && /依据|\[\[/.test(blocks);
  }],
  ['解析含错误类型', t => /错误类型/.test(t)],
  ['一题多变/变式', t => /一题多变|变式/.test(t)],
];

const recallChecks = [
  ['自测卡区', t => /##\s*自测卡/.test(t)],
  ['自测卡逐卡默认收起答案', t => parseRecallCards(t).allCardFold],
  ['自测卡逐卡答案含依据或出处并链回', t => parseRecallCards(t).allCardBasis],
  ['条目出处链回基础笔记', t => /\[\[/.test(t)],
  ['条目数可解析（≥1）', t => recallEntryCount(t) > 0],
  ['自测卡数量 ≥ 条目数 + 2（含辨析/情境）', t => {
    const cards = parseRecallCards(t).cards.length;
    return cards >= recallEntryCount(t) + 2;
  }],
  ['每张条目卡都对应一个条目（条目名出现在卡中）', t => recallCardsCoverEntries(t)],
  ['自测卡顺序已打乱（不按条目顺序）', t => recallCardsShuffled(t)],
  ['含易混辨析表', t => /##\s*易混辨析/.test(t)],
  ['自测卡含易混辨析卡', t => parseRecallCards(t).hasConfused],
  ['自测卡含情境应用卡', t => parseRecallCards(t).hasScenario],
  ['含学习建议（[!tip] 学习建议）且含日历提醒', t => /\[!tip\][-+]?\s*学习建议/.test(t) && /日历|提醒/.test(t)],
  ['用法含错题标 ⚠ 与 D+1/D+7/D+30', t => SPACING_MARK(t)],
];

const labChecks = [
  ['本节地图 callout', t => /\[!abstract\]\s*本节地图/.test(t)],
  ['目的与原理', t => /^##\s*目的与原理/m.test(t)],
  ['器材与环境', t => /^##\s*器材与环境/m.test(t)],
  ['操作步骤', t => /^##\s*操作步骤/m.test(t)],
  ['步骤表含做什么/为什么', t => /做什么/.test(t) && /为什么/.test(t)],
  ['步骤表含参数与单位', t => /参数/.test(t) && /单位/.test(t)],
  ['步骤表含预期现象', t => /预期现象/.test(t)],
  ['步骤表含易错/失败排查', t => /失败排查|易错/.test(t)],
  ['数据记录', t => /^##\s*数据记录/m.test(t)],
  ['常见故障与排查', t => /^##\s*常见故障与排查/m.test(t)],
  ['结果与讨论', t => /^##\s*结果与讨论/m.test(t)],
  ['自测/复盘区', t => /^##\s*自测(?:\s*\/\s*复盘)?\s*$/m.test(t)],
  ['实验室自测题量 3–4 道', t => {
    const n = parseSelfTest(t).items.length;
    return n >= 3 && n <= 4;
  }],
  ['实验室自测每题标合法【题型·难度】', t => parseSelfTest(t).validTags],
  ['实验室自测题按难度从低到高排序', t => parseSelfTest(t).levelsOrdered],
  ['实验室自测覆盖概念/辨析题', t => {
    const { types } = parseSelfTest(t);
    return types.some(x => x === '概念' || x === '辨析');
  }],
  ['实验室自测覆盖迁移/变式/综合题', t => {
    const { types } = parseSelfTest(t);
    return types.some(x => x === '迁移' || x === '变式' || x === '综合');
  }],
  ['实验室自测逐题有独立答案且含关键步骤/依据', t => parseSelfTest(t).allAnswered],
  ['实验室自测答案有实质内容（非“见上/略”）', t => parseSelfTest(t).answerSubstantive],
  ['实验室自测区含学习建议且含日历提醒', t => {
    const p = parseSelfTest(t);
    return p.learningTip && /验证学会|真正学会|长期保持|主动回忆|合上笔记|能否独立/.test(p.section) && /日历|提醒/.test(p.section);
  }],
  ['实验室自测挑战题 ≤1 且配折叠提示', t => {
    const p = parseSelfTest(t);
    return p.levels.filter(x => x === '挑战').length <= 1 && p.challengeTips;
  }],
  ['实验室自测用法含 ⚠ 与 D+1/D+7/D+30', t => SPACING_MARK(parseSelfTest(t).section)],
];

const overviewChecks = [
  ['课程信息含读者水平', t => {
    const sec = sectionMatching(t, '课程信息');
    return /读者水平\s*[:：]\s*\S+/.test(sec);
  }],
  ['课程信息含写作梯度', t => {
    const sec = sectionMatching(t, '课程信息');
    return /写作梯度\s*[:：]\s*\S+/.test(sec);
  }],
  ['章节树含章节链接', t => {
    const sec = sectionMatching(t, '章节树');
    return /\[\[[^\]]+\]\]/.test(sec);
  }],
  ['核心概念表', t => /\|/.test(sectionMatching(t, '核心概念表'))],
  ['概念关系图含 Mermaid 或链接', t => /```mermaid|\[\[[^\]]+\]\]/.test(sectionMatching(t, '概念关系图'))],
  ['学习路线与间隔复习计划含 D+1/D+7/D+30、建议日期与完成标记', t => {
    const sec = sectionMatching(t, '(?:学习路线.*|间隔复习计划.*)');
    return sec.includes('D+1') && sec.includes('D+7') && sec.includes('D+30')
      && sec.includes('建议日期') && sec.includes('完成') && /日历|提醒/.test(sec);
  }],
  ['学习建议含学会验证与复习建议', t => {
    const sec = sectionMatching(t, '学习建议');
    return sec.trim().length >= 20 && /主动回忆|合上|自测|复述|能否独立|验证学会|长期保持/.test(sec) && /日历|提醒/.test(sec);
  }],
  ['网络补全统计', t => sectionMatching(t, '网络补全统计').trim().length > 0],
  ['维护说明', t => sectionMatching(t, '维护说明').trim().length > 0],
];

const commonChecks = [
  ['标注三件套：来源与补全记录', t =>
    !t.includes('🌐 网络补全') || /##\s*来源与补全记录/.test(t)],
  ['标注三件套：网络补全 callout 含原文缺口/补什么/来源', t => networkCalloutsOk(t)],
  ['标注三件套：来源与补全记录含「用于补全」说明', t => networkSourceRecordOk(t)],
  ['标注三件套：[^wN] 脚注定义', t =>
    !t.includes('🌐 网络补全') || /^\[\^w\d+\]:/m.test(t)],
  ['无残留 <!-- 待补', t => !t.includes('<!-- 待补')],
  ['frontmatter 存在且含 title:', t => /^title\s*:/m.test(frontmatterText(t))],
  ['frontmatter 含 type:', t => /^type\s*:/m.test(frontmatterText(t))],
  ['frontmatter 含 spec_version:', t => /^spec_version\s*:/m.test(frontmatterText(t))],
  ['frontmatter spec_version 与 package 版本一致', t => {
    const v = frontmatterValue(t, 'spec_version');
    return !!v && (!EXPECTED_SPEC_VERSION || v === EXPECTED_SPEC_VERSION);
  }],
  ['脚注引用与定义配对（且网络补全有脚注）', t => footnotesOk(t)],
  ['表格结构完整（表头分隔行与列数一致）', t => tableStructureOk(t)],
  ['wikilink 目标有效（本文件标题；--vault 时含跨文件与附件）', (t, f) => linkTargetsOk(t, f)],
];

let filesTotal = 0, filesFailed = 0, checksFailed = 0;
const results = [];

for (const root of args) {
  if (!existsSync(root)) {
    console.error(`[FAIL] 路径不存在：${root}`);
    filesFailed++;
    results.push({ file: root, profile: null, missing: ['路径不存在'] });
    continue;
  }
  const files = collectMd(root);
  if (files.length === 0) {
    console.log(`[SKIP] 没有可检查的 .md：${root}`);
    continue;
  }
  for (const file of files) {
    filesTotal++;
    const text = readFileSync(file, 'utf8').replace(/^﻿/, '');
    const isOverview = basename(file) === '00 课程总览.md' || frontmatterValue(text, 'type') === 'overview';
    const detected = isOverview ? 'overview'
      : (/##\s*题目索引/.test(text) ? 'problems'
        : (file.includes('记背') || /##\s*自测卡/.test(text) ? 'recall'
          : (/^##\s*操作步骤/m.test(text) ? 'lab' : 'base')));
    const profile = forceType ?? detected;
    const label = profile === 'problems' ? '（题目集）'
      : profile === 'recall' ? '（记背清单）'
        : profile === 'lab' ? '（实验/实操）'
          : profile === 'overview' ? '（课程总览）' : '';
    const typed = profile === 'overview'
      ? overviewChecks
      : profile === 'problems'
      ? problemChecks
      : profile === 'recall'
        ? recallChecks
        : profile === 'lab'
          ? labChecks
          : (forceType === 'base' || isBaseNote(file) ? baseChecks : []);
    const checks = [...typed, ...commonChecks];
    const missing = checks.filter(([, fn]) => !fn(text, file)).map(([name]) => name);
    results.push({ file, profile, label, missing });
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
if (reportArg) {
  writeFileSync(reportArg.slice('--report='.length), JSON.stringify({
    filesTotal, filesFailed, checksFailed, results,
  }, null, 2), 'utf8');
}
process.exit(filesFailed > 0 ? 1 : 0);
