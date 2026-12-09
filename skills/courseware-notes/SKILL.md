---
name: courseware-notes
description: 把课件（PDF / DOC / DOCX / PPT / PPTX / TXT）提取成 Markdown 复习笔记时使用，提供本机实测的工具链（LibreOfficeKit 渲染与格式转换、python-pptx / python-docx 抽取脚本、PDF 逐页看图分批策略）以及面向自学者的 Obsidian 笔记模板（先行组织者、example-first、例题变式梯度、常见误区、内嵌自测）、联网补全标注规范、断链校验和常见报错处理。
whenToUse: 需要读课件文件、把课件整理成笔记、渲染 PDF/PPT 页面为图片、生成基础笔记与记背清单、检查 Obsidian 笔记链接与格式时。
---

# 课件笔记工具链（本机实测，Windows）

预设 `notes` 的工作契约在 persona 里；本技能只给**怎么做出来**的技术细节。所有路径均在当前机器实测通过。

## 0 格式决策表

| 源格式 | 首选 | 说明 / 兜底 |
| --- | --- | --- |
| `.pdf` | dsoffice `render` → `read_image` 看图 | **不能**转 txt（`pdf → txt` 返回 `unsupported-format`）；公式、图表、中文排版看图最准 |
| `.pptx` `.ppt` | python-pptx 抽文字 → 缺图/公式时 `convert` 成 pdf 再 `render` | ppt 没有 `→txt` 转换（`ppt → txt` 不支持），只能转 pdf/docx/odt |
| `.docx` | python-docx 抽段落+表格；有公式/图 → `convert` 成 pdf 再 `render` | Word 公式（OMML）转 txt 会丢/乱，必须看图 |
| `.doc` | dsoffice `convert --input a.doc --output a.docx`（或直接 `a.txt`） | 老 doc 先用 `convert` 升级，再按 docx 处理 |
| `.txt` `md` | `read` 直接读 | 若乱码，用 python 探测编码（见 §6） |
| `.xlsx`（若有） | `convert --input a.xlsx --output a.csv` | 本预设一般用不到 |

原则：**纯文字用脚本抽（省 token、精确），公式/图表/版式渲染成图片用视觉读**。

## 1 定位本机工具（先探测，找不到再兜底）

三个路径都不写死：用环境变量 + 探测定位，探到再往下用。

```powershell
# Harness 安装目录（resources 在安装目录下）
$resources = @(
  "$env:LOCALAPPDATA\Programs\DeepSeek Harness\resources",
  "$env:ProgramFiles\DeepSeek Harness\resources"
) | Where-Object { Test-Path (Join-Path $_ "app.asar.unpacked") } | Select-Object -First 1

# LibreOfficeKit CLI：渲染 PDF/PPT 页面、做格式转换（Harness 自带）
$cli = Join-Path $resources "app.asar.unpacked\dsh\node_modules\@deepseek-ai\libreoffice-kit\lib\cli.js"

# 内置 Python：自带 python-docx / python-pptx / Pillow
$py = Join-Path $env:DSH_HOME "dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe"

# Node：会话里能用的那个，其次是 Harness 运行时自带的
$node = @(
  (Get-Command node -ErrorAction SilentlyContinue).Source,
  (Join-Path $resources "runtime\primary-runtime\dependencies\node\bin\node.exe")
) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1

# 两个都没有时，在常见安装根目录浅层找一次（深度 3，跳过系统目录）
if (-not $node) {
  $node = Get-ChildItem "$env:ProgramFiles", "$env:LOCALAPPDATA", "$env:APPDATA" -Depth 3 -Filter node.exe -File -ErrorAction SilentlyContinue |
    Select-Object -First 1 -ExpandProperty FullName
}

Test-Path $resources, $cli, $py, $node
```

`$cli` 不存在时（Harness 升级换了目录），在安装目录下找一次真实文件：

```powershell
Get-ChildItem "$env:LOCALAPPDATA\Programs\DeepSeek Harness\resources" -Recurse -Directory -Filter "libreoffice-kit" -ErrorAction SilentlyContinue |
  Select-Object -First 3 @{n='dir';e={$_.FullName}}
```

注意 `app.asar.unpacked` 下才是可直接执行的真实文件；`app.asar` 里的只是打包副本，不能当普通路径用。

`$py` 不存在时按 `Get-ChildItem "$env:DSH_HOME\dsh-runtimes" -Recurse -Filter python.exe` 兜底；仍找不到就说明这台机器只有 LibreOfficeKit，DOCX/PPTX 抽取改为「转 PDF → 渲染看图」。

`$py` 自带：`python-docx`、`python-pptx`、`Pillow(PIL)`、`lxml`、`numpy`、`pandas`、`openpyxl`。
**没有 pypdf / PyMuPDF / pdfplumber / pdfminer**：不要规划用 Python 抽 PDF 文字，一律走渲染看图。不要 `pip install`（无网络保证、污染运行时）。

`soffice`、`pdftotext`、`tesseract`、`pandoc` 都不在 PATH，也不要去找。

## 2 dsoffice（LibreOfficeKit）命令

统一调用形式：`& $node $cli <子命令> [选项]`

### 2.1 看能力
```powershell
& $node $cli capabilities
```
输出各格式的 `conversions`、`imageRendering` 输入格式、页数/像素上限（`maxPages` 100、`maxPixels` 16777216）。换机器或升级后先跑一次。

### 2.2 渲染页面为 PNG
```powershell
& $node $cli render --input "C:\...\1.1函数.pdf" --output-dir "C:\...\.notes-cache\1.1函数\pages" --pages all
```

规则（踩过的坑）：
- `--pages` 只接受 `all` 或逗号列表 `1,2,5`；**范围写法 `1-5` 会被拒绝**。
- `--output-dir` **必须不存在**，已存在直接报 `EEXIST`：每次渲染换新目录名，或先删。
- 产物：`page-0001.png`（1440×1080，dpi 144，中文清晰可读）+ `manifest.json`（`pageCount`、dpi）。
- 单次最多 100 页：超过 100 页的 PDF 按 `1,2,...,100` 分批，或只渲本次要读的页。

### 2.3 转换格式
```powershell
# ppt/pptx/odp -> pdf（之后 render 看图）
& $node $cli convert --input "C:\...\7.1常数项级数.pptx" --output "C:\...\.notes-cache\7.1常数项级数\slides.pdf"
# doc/docx -> txt（纯文字场景，快）
& $node $cli convert --input "C:\...\讲义.docx" --output "C:\...\.notes-cache\讲义\讲义.txt"
# doc -> docx
& $node $cli convert --input "C:\...\旧讲义.doc" --output "C:\...\.notes-cache\旧讲义\旧讲义.docx"
```
只允许 `capabilities` 里列出的转换；报 `{"code":"unsupported-format"}` 时换路线，不要重试同一组合。

## 3 PDF：分批看图（核心手法）

1. 先渲前 3 页确认这是不是课件正文（封面可能只有装饰字体）。
2. 按 **5–8 页一批** `read_image` 连续读；每批读完立刻把该批结构化转录写进 `.notes-cache/<文件名>/transcript-p001-008.md`，再读下一批。**不要读完 30 页再动笔**，上下文会被图片挤爆。
3. 转录只写信息，不抄版式：标题层级、定义、定理、公式（LaTeX）、例题与答案、图表含义、页码。
4. 公式特别密或字号小：用 PIL 裁切放大再读，或 `render --pages 12` 单页细看。
   ```powershell
   & $py -c "from PIL import Image; im=Image.open(r'C:\...\page-0012.png'); w,h=im.size; im.crop((0,0,w,int(h*0.5))).resize((int(w*1.6),int(h*0.5*1.6))).save(r'C:\...\p12-top.png')"
   ```
5. 扫描版/拍摄版模糊：`read_image` 仍读不出就明确报告「第 N 页无法识别」，不要猜。

## 4 PPTX / PPT

### 4.1 抽文字（首选）
把脚本写到 `.notes-cache\tools\extract_pptx.py`，跑一次复用：

```python
import sys, os
from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE_TYPE

src, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
prs = Presentation(src)
lines = []
for i, slide in enumerate(prs.slides, 1):
    lines.append(f"\n===== slide {i} =====")
    for shape in slide.shapes:
        if shape.has_text_frame:
            for p in shape.text_frame.paragraphs:
                t = "".join(r.text for r in p.runs).strip()
                if t:
                    lines.append("  " * p.level + t)
        if getattr(shape, "has_table", False) and shape.has_table:
            for row in shape.table.rows:
                lines.append("| " + " | ".join(c.text.strip().replace("\n", " ") for c in row.cells) + " |")
        if shape.shape_type == MSO_SHAPE_TYPE.PICTURE:
            img = shape.image
            fn = os.path.join(out, f"slide{i:03d}-pic{shape.shape_id}.{img.ext}")
            with open(fn, "wb") as f:
                f.write(img.blob)
            lines.append(f"[图片] {os.path.basename(fn)}")
    if slide.has_notes_slide:
        nt = slide.notes_slide.notes_text_frame.text.strip()
        if nt:
            lines.append("[备注] " + nt.replace("\n", " / "))
with open(os.path.join(out, "slides.txt"), "w", encoding="utf-8") as f:
    f.write("\n".join(lines))
print(f"{len(prs.slides)} slides -> {os.path.join(out, 'slides.txt')}")
```

```powershell
& $py "C:\...\.notes-cache\tools\extract_pptx.py" "C:\...\7.1常数项级数.pptx" "C:\...\.notes-cache\7.1常数项级数"
```

### 4.2 看图（公式、示意图、动画分步）
`convert` 成 pdf → `render --pages all` → 只挑有公式/图的页 `read_image`（先看 `slides.txt` 里的 `[图片]` 标记定位页号）。

## 5 DOCX / DOC

先 `convert` 出 txt 看结构；表格多、公式多时用脚本：

```python
import sys, os
from docx import Document
from docx.text.paragraph import Paragraph
from docx.table import Table

src, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
doc = Document(src)
buf = []
for item in doc.iter_inner_content():
    if isinstance(item, Paragraph):
        t = item.text.strip()
        if t:
            style = (item.style.name or "")
            prefix = "## " if style.startswith("Heading 1") else ("### " if style.startswith("Heading") else "")
            buf.append(prefix + t)
    elif isinstance(item, Table):
        for row in item.rows:
            buf.append("| " + " | ".join(c.text.strip().replace("\n", " ") for c in row.cells) + " |")
with open(os.path.join(out, "doc.txt"), "w", encoding="utf-8") as f:
    f.write("\n".join(buf))
print(f"{len(buf)} blocks -> {os.path.join(out, 'doc.txt')}")
```

Word 公式（OMML）与图片：`convert` 成 pdf → `render` → 看图补公式。**不要凭 txt 里的残缺公式猜**。

## 6 TXT / 编码

```powershell
& $py -c "import sys;d=open(sys.argv[1],'rb').read();print(d[:4]);print(d.decode('utf-8',errors='replace')[:400]);print('---GBK---');print(d.decode('gb18030',errors='replace')[:400])" "C:\...\note.txt"
```
优先 UTF-8；中文老文件常见 GB18030，能读就按它读，不要反复试错。

## 7 写笔记（Obsidian 原生语法，不依赖插件）

Obsidian 默认不装 Dataview / Templater，读者环境未知，**禁止使用 dataview 查询块与 templater 语法**；只用 frontmatter、callout、脚注、wikilink、表格。

### 7.1 frontmatter
```markdown
---
title: 1.1 函数
course: 高等数学
chapter: 第01章 极限与连续
type: 基础笔记   # 或 记背清单
source: 1.1函数.pdf
pages: 1-31
created: YYYY-MM-DD
updated: YYYY-MM-DD
tags: [高等数学, 极限, 连续]
---
```

### 7.2 基础笔记骨架（自学友好版，对应 persona §3 的六条设计原则）
```markdown
# 1.1 函数

> [!abstract] 本节地图
> 本节在整章中的位置（承接哪节、为哪节铺路）、需要的先备（链 [[0.2 预备知识]]）、学完能干什么。三五句话。

> [!note] 先备回顾
> 一两句唤醒本节依赖的旧知识，各链回对应笔记；没有依赖就删掉这个 callout。

## 一、直觉与实例
（2-3 个由具体到抽象的引例，先建立概念意象；example-first，不空降定义）

## 二、定义
### 2.1 函数的定义
**直觉**：一句话说清它在干什么。
**定义**：（LaTeX：行内 $f: D \to \mathbb{R}$，块级 $$...$$）
**正例 / 非例**：各一个，对比出关键属性。

## 三、定理与证明
### 3.1 有界性定理
**条件**：…
**结论**：…
**证明**：…
**何时用**：…

## 四、例题与变式
### 例 1.1（模仿例）
**题**：…
**关键步骤（子目标）**：① … ② …
**解**：…
### 例 1.2（变式：只改一个条件）
**题**：… **解**：… **变在哪**：与例 1.1 相比改动的是…，因此方法里哪一步跟着变。
### 例 1.3（综合）
**提示**（分级，先小后大）：…
**解**：…

## 五、方法总结
| 触发特征 | 首选方法 | 理由 |

## 六、易错点与常见误区
> [!warning] 常见误区
> **错误想法**：…
> **为什么错**：…
> **正确理解**：…

## 自测
1. （覆盖本节核心，先让读者检索回忆）
2. …
<details><summary>答案</summary>
1. … 2. …
</details>

## 来源与补全记录
[^w1]: [标题](https://…)，YYYY-MM-DD 访问。用于补全：xxx
```

要点：例题必须成梯度（模仿 → 变式 → 综合），覆盖本节题型的关键变化维度；难题给分级提示而不是直接甩答案；公式、图表与其说明写在一处，不让读者来回翻。

### 7.3 记背清单骨架
```markdown
# 记背 · 第01章 极限与连续

> [!tip] 一句话
> 本章必须先背下来的东西。

## 公式速查
| 名称 | 公式 | 适用条件 | 备注 |

## 常用结论
| 结论 | 何时用 |

## 解题套路
| 看到什么 | 立刻想到 |

## 易混辨析
| 概念 A | 概念 B | 关键差异 |

## 常见陷阱
```
文科版把「公式速查」换成「名言名句」（原文 / 出处 / 作者 / 适用话题）、「时间线」、「人物与作品」、「术语对照」；「易混辨析」保留（如易混人物、易混概念对照）。

### 7.4 网络补全标注（与 persona 一致）
```markdown
> [!info] 🌐 网络补全
> 补什么：课件只给结论，未给连续性的三个等价定义。
> 来源：[MIT 18.100A Lecture 5](https://…)｜[Wolfram MathWorld: Continuous](https://…)（YYYY-MM-DD 访问）
```
正文对应位置用 `[^w1]`，文末 `## 来源与补全记录` 给完整条目。课件原文内容**不加**任何标注。

### 7.5 双向链接
- 同一 Vault 内用短形式 `[[1.1 函数]]`；重名文件才写完整路径 `[[01 基础笔记/第01章 极限与连续/1.1 函数|1.1 函数]]`。
- 基础笔记里的待背公式链到记背清单：`[[记背 · 第01章 极限与连续#公式速查]]`。
- 章节树统一维护在 `00 课程总览.md`。

### 7.6 写文件
用 `write` / `edit` 工具，UTF-8。写完抽查：

```powershell
Get-Content -Encoding UTF8 "<Vault>\<课程名>\01 基础笔记\第01章 极限与连续\1.1 函数.md" -TotalCount 15
```

### 7.7 自学可读性清单（写完每篇过一遍，对应 persona §3）
- [ ] 开头有「本节地图」（位置 / 先备 / 目标），先备都链回了旧笔记
- [ ] 定义之前有引例或直觉（example-first），新概念有正例 + 非例对比
- [ ] 例题成梯度：模仿例 → 变式（标出改了哪个条件）→ 综合题，每例标关键步骤
- [ ] 常见误区有 `[!warning]` callout：错误想法 → 为什么错 → 正确理解
- [ ] 末尾有 2-4 道自测题，答案折叠在 `<details>` 里
- [ ] 公式/图表与说明在一处；无「见前文」「见课件」式空指针；复杂度由浅入深，无跳变
- [ ] 网络补全的 callout、脚注、文末来源记录三件套齐全（§7.4）

## 8 断链与格式校验

```powershell
# 列出某篇里所有 wikilink 目标
Select-String -Path "C:\...\*.md" -Pattern '\[\[([^\]|#]+)' -AllMatches | ForEach-Object { $_.Matches } | ForEach-Object { $_.Groups[1].Value } | Sort-Object -Unique
```
把结果与 `glob` 到的实际文件名比对；断链要么改链接，要么补文件。同时检查：编号连续、`<!--` 无残留、脚注有定义、frontmatter 有 title/type。

## 9 报错对照表

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| `EEXIST` / 输出目录已存在 | `--output-dir` 必须不存在 | 换新目录或先删 |
| `{"code":"unsupported-format"}` | 该转换不允许（pdf→txt、ppt→txt） | 换路线：渲染看图 / 先转 pdf |
| 渲染出的 PNG 全白/乱码 | 缺字体或输入损坏 | 换 `convert` 成 pdf 再渲染；仍失败则报告 |
| `--pages 1-5` 报错 | 不收范围写法 | 改成 `1,2,3,4,5` |
| python 脚本 `ModuleNotFoundError: docx` | 用了系统 Python | 必须用 §1 的 `$py` |
| `read_image` 看不清小字 | 分辨率不够 | 裁切 + 放大再读，或 `render` 单页 |

## 10 上下文预算

- 图片是最贵的输入：一次 5–8 页，读完即转录落盘，原文不再回看。
- 转录、抽取文本、渲染清单等中间产物一律写 `.notes-cache/` 再按需重读片段，不把大段原文留在对话里——压缩/compaction 应作用于这些内容，而不是行为规则。
- 长课件（>60 页）分章推进，每章结束更新一次 `00 课程总览.md` 与 todo。
- 章节独立时可分派 `subagent` 并行提取，但模板与编号必须由主 agent 统一给出；子代理只回传蒸馏后的要点，不回传原始转录全文。
