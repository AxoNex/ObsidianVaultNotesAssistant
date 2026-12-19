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
### 例 1.2（补全题）
**题**：…（与例 1.1 同型，解答中关键步骤挖空，让读者自己补完）
**解（挖空处标出）**：…
### 例 1.3（变式：只改一个条件）
**题**：… **解**：… **变在哪**：与例 1.1 相比改动的是…，因此方法里哪一步跟着变。
### 例 1.4（综合）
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
> [!tip] 用法：先遮住答案作答；做错的题在题号旁标 ⚠，隔天重做。
1. 【辨析·基础】…（概念辨析：正例 / 非例或易混概念二选一，说出判断依据）
2. 【变式·应用】…（与例题同型，只改一个条件或换一种表示）
3. 【误区·应用】…（取本节常见误区里的错误想法，问错在哪、正确理解是什么）
4. （前章交错）【迁移·应用】…（从第 2 节起；取自前面章节，链回 [[旧笔记]]）

> [!success]- 答案
> 1. 关键步骤：…；依据：…
> 2. 关键步骤：…；依据：…
> 3. 错在：…；正确理解：…；依据：…
> 4. 关键步骤：…；依据：…

## 来源与补全记录
[^w1]: [标题](https://…)，YYYY-MM-DD 访问。用于补全：xxx
```

要点：例题必须成梯度（模仿 → 补全 → 变式 → 综合），覆盖本节题型的关键变化维度；难题给分级提示而不是直接甩答案；公式、图表与其说明写在一处，不让读者来回翻。

### 7.2.1 自测出题矩阵（出题规则，persona §3.5、§7.7 与 eval-notes 同步）
每道自测题在题号后标 `【题型·难度】`：题型 ∈ 概念 / 辨析 / 变式 / 误区 / 迁移 / 综合，难度 ∈ 基础 / 应用 / 挑战；全篇 **2–4 题**（含挑战题），按难度从低到高排。

| 题型 | 考什么 | 出法（问法示例） |
| --- | --- | --- |
| 概念 | 定义与条件 | 「……的条件是什么？缺了哪条会怎样？」 |
| 辨析 | 正例 / 非例、易混概念 | 「下列属于 / 不属于……的是？为什么？」 |
| 变式 | 换一个条件或换表示 | 同例题型、只改一个条件，问「哪一步跟着变？」 |
| 误区 | 本节 `[!warning]` 里的错误想法 | 「有同学说……，他错在哪？正确理解是？」 |
| 迁移 | 新情境里用本节方法 | 「把……换成……情境，会得到什么？」 |
| 综合 | 多个知识点合用 | 把本节方法与先备 / 前章方法组合成两三步的题 |

配额（2–4 题内必须同时满足）：
- **题型**：概念或辨析 ≥ 1 道；变式或迁移或综合 ≥ 1 道；**误区 ≥ 1 道**（直接取自本节 `[!warning]` 的错误想法，不另造）。
- **难度**：至少 1 道 `基础`（定义 / 例题直接可做，让新手抓得住）；至少 1 道 `应用` 或 `挑战`。`【…·挑战】` 可选且至多 1 道，必须配默认折叠的 `> [!tip]- 提示` callout（先小后大，不直接给答案）——基础题必做、挑战题选做。
- **间隔与交错**：从第 2 节起至少 1 道前面章节的题，题干前标 `（前章交错）` 并链回来源笔记；优先轮换更早的章节，不只混上一节。
- **答案**：仍用默认收起的 `> [!success]- 答案` callout；每题写「关键步骤：…；依据：…」（依据 = 定义 / 定理 / 例题或笔记链接），误区题写「错在：…；正确理解：…」——只给最终结果不算答完。
- **用法行**：自测区开头写「先遮住答案作答；做错的题在题号旁标 ⚠，隔天重做」——错题标记让读者隔天重做，形成间隔复习。

填充样例（合格成品的最小长相，写作时照这个密度与格式填）：
```markdown
---
title: 第 2 章 2.1 导数的几何意义
---
# 2.1 导数的几何意义

> [!abstract] 本节地图
> 位置：第 1 章讲了极限（[[1.3 极限的定义]]），本节用极限定义「瞬时变化率」，是第 3 章求导法则的出发点。
> 先备：极限、直线斜率。学完能：从图上看导数正负；用定义求简单函数在某点的导数。

## 先备回顾
- 极限 $\lim_{x\to a}f(x)$ 的含义（[[1.3 极限的定义]]）
- 直线斜率 $k=\dfrac{\Delta y}{\Delta x}$

## 直觉与实例
**引例 1（具体）**：汽车 2 小时跑 120 km，平均速度 60 km/h；但仪表盘显示的是「这一瞬间」的速度——时间间隔缩到 0，平均速度变成瞬时速度。
**引例 2（半抽象）**：$y=x^2$ 在 $x=1$ 处取 $x=1.1$ 连割线，斜率 2.1；改取 $x=1.01$，斜率 2.01——间隔越小，割线越贴近「切线」。
**正例 / 非例**：$f(x)=x^2$ 在 $x=1$ 可导（切线唯一）；$f(x)=|x|$ 在 $x=0$ 不可导（左右割线极限不一致）。

## 定义
> [!note] 定义 2.1（导数）
> $f'(x_0)=\lim_{\Delta x\to 0}\dfrac{f(x_0+\Delta x)-f(x_0)}{\Delta x}$（极限存在时）。
> **几何意义**：切线斜率。**什么时候用**：刻画「某一点的变化快慢 / 切线」；$f'(x_0)>0$ 表示在 $x_0$ 附近上升。

## 例题与变式
### 例 2.1（模仿例）
**题**：用定义求 $f(x)=x^2$ 在 $x_0=3$ 的导数。
**关键步骤（子目标）**：① 写差商 ② 化简约去 $\Delta x$ ③ 取极限
**解**：$\dfrac{(3+\Delta x)^2-9}{\Delta x}=6+\Delta x\to 6$，故 $f'(3)=6$。
### 例 2.2（补全题）
**题**：用定义求 $f(x)=x^3$ 在 $x_0=1$ 的导数。
**解（挖空处标出）**：$\dfrac{(1+\Delta x)^3-1}{\Delta x}=\underline{3+3\Delta x+(\Delta x)^2}\to\underline{3}$。
### 例 2.3（变式：只改一个条件）
**题**：求 $f(x)=x^2$ 在任意点 $x_0=a$ 的导数。**变在哪**：定点换任意点，方法不变，结果从「一个数」变成导函数 $f'(a)=2a$。

> [!warning] 常见误区
> - 「导数就是平均速度」——平均速度是差商（$\Delta x$ 有限），导数是 $\Delta x\to 0$ 的极限，差一个取极限。
> - 「切线是只交一个点的直线」——$y=x^3$ 在 $x=0$ 的切线 $y=0$ 还与曲线交于别处；切线是割线的极限位置，不看交点数。

## 方法总结
用定义求导三步：写差商 → 化简约去 $\Delta x$ → 取极限。分段点、绝对值尖点等求导法则「失灵」处必须回到定义。

## 自测
> [!tip] 用法：先遮住答案作答；做错的题在题号旁标 ⚠，隔天重做。
1. 【变式·基础】用定义求 $f(x)=\dfrac{1}{x}$ 在 $x_0=2$ 的导数。
2. 【误区·应用】有同学说「$f'(x_0)$ 就是这一段上的平均速度」，他错在哪？正确理解是什么？
3. （前章交错）【辨析·基础】$\varepsilon$-$\delta$ 定义中「$\delta$ 依赖于 $\varepsilon$」是什么意思？（[[1.3 极限的定义]]）
> [!success]- 答案
> 1. 关键步骤：写差商 → 约去 $\Delta x$ → 取极限；依据：导数定义。差商 $=\dfrac{1/(2+\Delta x)-1/2}{\Delta x}=\dfrac{-1}{2(2+\Delta x)}\to-\dfrac14$。
> 2. 错在：平均速度是 $\Delta x$ 有限时的差商，导数是 $\Delta x\to0$ 的极限；正确理解：导数是割线斜率的极限；依据：本节定义 2.1 与常见误区。
> 3. 关键步骤：先给定任意 $\varepsilon>0$，再找对应的 $\delta>0$；依据：[[1.3 极限的定义]]。$\varepsilon$ 越小，$\delta$ 通常越小。
```

### 7.3 记背清单骨架
准入门槛（与 persona §1 一致）：**清单只收已在基础笔记中理解性展开过的结论**（先理解、后入清单）；用户直接要「背诵清单」而没有对应基础笔记时，先确认——要么先建基础笔记，要么明确告知这是无理解挂靠的机械记忆材料。
使用方式（写进每份清单开头）：**表格是「查」的，自测卡才是「记」的**——复习用自测卡做检索练习，不通读表格（通读=流利错觉）。
```markdown
# 记背 · 第01章 极限与连续

> [!tip] 一句话
> 本章必须先背下来的东西。用法：表格随用随查；记背靠下方「自测卡」——只看问题，先默写/口述答案，再展开核对，做错的标 [!warning] 隔天重做。

## 公式速查
| 名称 | 公式 | 适用条件 | 出处 |
| 洛必达法则 | $…$ | 0/0 或 ∞/∞ 型 | [[1.3 洛必达法则]] |

## 常用结论
| 结论 | 何时用 | 出处 |

## 解题套路
| 看到什么 | 立刻想到 | 出处 |

## 易混辨析
| 概念 A | 概念 B | 关键差异 | 出处 |

## 常见陷阱
- 陷阱一句话（出处 [[…]]）

## 自测卡
1. 洛必达法则的适用条件是什么？
   > [!success]- 答案
   > 0/0 或 ∞/∞ 型，且分子分母在去心邻域内可导、分母导数不为零……（出处 [[1.3 洛必达法则]]）
2. …
```
要点：
- 每张表的**出处列必须链回基础笔记对应小节**——读者对某条没印象时一键回到理解情境，清单不成为脱离概念的符号串。
- **自测卡覆盖本清单全部条目**（每条目一卡），答案折叠为默认收起的 callout（`> [!success]- 答案`）；卡序打乱（不按表格顺序排），自带交错效果。
- **卡片不只名词解释**：全部条目一卡之外，至少 1 张易混辨析卡（给一个例子或条件，问属于 A 还是 B、为什么，对应「易混辨析」表）和至少 1 张情境应用卡（给一个小情境，问用哪条结论或套路）；问题写成问句，答案仍折叠并带出处。
- 清单与基础笔记不重复正文：清单只放结论 + 出处链接，推导与例题只在基础笔记。
文科版把「公式速查」换成「名言名句」（原文 / 文献出处 / 作者 / 适用话题）、「时间线」、「人物与作品」、「术语对照」；「易混辨析」保留（如易混人物、易混概念对照）；出处列与自测卡规则不变。

### 7.4 网络补全标注（与 persona 一致）
```markdown
> [!info] 🌐 网络补全
> 补什么：课件只给结论，未给连续性的三个等价定义。
> 来源：[MIT 18.100A Lecture 5](https://…)｜[Wolfram MathWorld: Continuous](https://…)（YYYY-MM-DD 访问）
```
正文对应位置用 `[^w1]`，文末 `## 来源与补全记录` 给完整条目。课件原文内容**不加**任何标注。

### 7.5 双向链接
- 同一 Vault 内用短形式 `[[1.1 函数]]`；重名文件才写完整路径 `[[01 基础笔记/第01章 极限与连续/1.1 函数|1.1 函数]]`。
- 基础笔记里的待背公式链到记背清单：`[[记背 · 第01章 极限与连续#公式速查]]`；反向也要有：记背清单每条目的出处列链回基础笔记小节（见 §7.3）。
- 章节树统一维护在 `00 课程总览.md`。

### 7.6 写文件
用 `write` / `edit` 工具，UTF-8。写完抽查：

```powershell
Get-Content -Encoding UTF8 "<Vault>\<课程名>\01 基础笔记\第01章 极限与连续\1.1 函数.md" -TotalCount 15
```

### 7.7 自学可读性清单（写完每篇过一遍，对应 persona §3）
- [ ] 开头有「本节地图」（位置 / 先备 / 目标），先备都链回了旧笔记
- [ ] 定义之前有引例或直觉（example-first），新概念有正例 + 非例对比
- [ ] 例题成梯度：模仿例 → 补全题（关键步骤挖空）→ 变式（标出改了哪个条件）→ 综合题，每例标关键步骤
- [ ] 常见误区有 `[!warning]` callout：错误想法 → 为什么错 → 正确理解
- [ ] 末尾有 2–4 道自测题，每题标 `【题型·难度】`：概念或辨析 ≥ 1、变式或迁移或综合 ≥ 1、误区 ≥ 1（取自 `[!warning]`）；难度含基础 + 应用或挑战，挑战题配默认折叠的 `> [!tip]- 提示`；第 2 节起至少 1 道带 `（前章交错）` 并链回旧笔记
- [ ] 自测区有「错题标 ⚠、隔天重做」用法行；答案折叠在默认收起的 `> [!success]- 答案` callout 里，每题写关键步骤 + 依据，误区题写错在 / 正确理解
- [ ] 公式/图表与说明在一处；无「见前文」「见课件」式空指针；复杂度由浅入深，无跳变
- [ ] 网络补全的 callout、脚注、文末来源记录三件套齐全（§7.4）

机器抽检：bundle 仓库的 `scripts/eval-notes.mjs <笔记目录>` 可自动检查本清单中可机器化的项（本节地图、折叠 callout 自测、题型标签与配额、前章交错标记、难度分层与挑战提示、答案依据、⚠ 用法行、`[!warning]`、标注三件套、待补残留等），适合整章写完后批量过一遍；题目集笔记（§7.9）会自动切换到题目集检查项（题目索引 / 题干 / 考点 / 解答 / 变式），也可用 `--type=problems` / `--type=base` 强制指定。

### 7.8 实操/实验笔记骨架（实验课、软件操作课等程序性内容，对应 persona §8）
```markdown
# 实验 3 标题

> [!abstract] 本节地图
> 同基础笔记：本实验在课程中的位置、需要的先备（链回 [[基础笔记]]）、做完能掌握什么。

## 目的与原理
本实验要验证/练习什么；原理一两句说清，详细推导链回基础笔记，不重复正文。

## 器材与环境
| 器材/软件 | 规格/版本 | 备注 |

## 操作步骤
| 步 | 做什么 | 为什么（设计决策） | 参数 | 预期现象 | 易错点 |
（步骤与对应装置图/截图写在同一处，就地引用 99 附件 里的图，不让读者来回翻）

## 数据记录
| 测量量 | 数据 | 处理 |

## 常见故障与排查
| 现象 | 可能原因 | 处理 |

## 结果与讨论
```
要点：程序性信息必须精确完整、随用随取——读者不看课件、不问人，照着表就能复现；「适量」「片刻」「稍等」这类模糊量一律换算成可操作的量（克、毫升、秒、次数）；设计决策（为什么这样做）与执行序列分开标注，不让读者在步骤里猜动机。

### 7.9 题目集笔记骨架（练习册 / 题单 / 试卷整理，persona 任务类型 B）
文件位置：`01 基础笔记/<章>/<题目集名>.md`；题目不进 02 记背清单（02 只放结论性内容）。
**动笔前必须问用户两件事**：①格式——用本节默认格式（每题四块 callout + 文件顶部跳转索引）还是自定义格式，自定义则让用户描述块结构，并按用户描述写；②题号——是否保留原书题号（如「3-2」，便于对照原书），不保留则按顺序重编号。默认格式：
```markdown
# 《练习册名》第 3 章题目整理

> [!abstract] 本节地图
> 这份题目覆盖哪些知识点（链回 [[基础笔记]]）、适合什么时候做、做完应达到什么。

## 题目索引
| 题号 | 考点 | 难度 | 易错 |
| [[#题目 1]] | [[2.1 导数的几何意义]] | ★★ | 符号 |
| [[#题目 2]] | [[2.2 求导法则]] | ★ | |

## 题目 1
> [!question] 题目
> 题干原文照录；有图就地引用 99 附件，不凭记忆改写题目。

> [!success]- 解答一
> 完整步骤，不写「略」；每步写明做什么 + 依据什么（如「两边同除 Δx，因为 Δx≠0」）；关键步骤（子目标）：① … ② …

> [!success]- 解答二（法二）
> 一题多解时每个解法一个块，标清思路差异。

> [!note]- 解析
> 考点：[[2.1 导数的几何意义]]；思路一句话；易错点：…
> 一题多变：改哪个条件 → 题目变成什么样 → 解法哪一步跟着变（至少 1 个变式，一次只改一个条件）。

> [!tip]- 答案
> 最终结果。

## 题目 2
…

## 方法汇总
把题目按解法归堆：触发词（看到什么特征）→ 用哪个方法 → 注意什么。
```
要点：
- 每题固定四块、顺序不变：**题目 → 解答（多个解法则多个块）→ 解析 → 答案**；解答/解析/答案用折叠 callout（`[!…]-`），让读者先自己做再展开——这是检索练习的默认设置。
- 索引表题号必须是 `[[#题目 N]]` 跳转链接，点击直达对应题目；难度/易错两列让读者自选刷题路径。用户选保留原题号时，标题写 `## 题目 3-2`（原书题号）、索引链接同步为 `[[#题目 3-2]]`，全篇编号规则统一，不混用。
- **解答必须步骤详细、不跳步**：每一步写明「做什么 + 依据什么（用到的公式/定理，能链回基础笔记就加 [[链接]]）」；「化简得」「显然」「代入得」这类跳步词一律展开成实际运算过程。目标读者是没有老师可问的初学者，跳步就是不可修复的断点。
- 题干一律原文照录。练习册自带答案照录进答案块；**没有答案、解答为 agent 自己推导的题**，在题目块下加 `> [!question] 答案待核`，并在文末「来源与补全记录」里说明哪些题的解答未经原书核对。

### 7.10 知识点深挖骨架（用户点名「讲透某概念」，persona 任务类型 C）
两种产出：小节级深挖 → 直接增量更新原笔记；跨节/跨章主题深挖 → 独立篇 `01 基础笔记/<章>/深挖-<主题>.md`，与原笔记互相链接。
做法：在原笔记基础上把 §7.2 的各环节**加密**，不另起炉灶重复正文——
- 直觉与实例加密：补第二种直觉（几何 / 物理 / 生活中的另一个模型），正例、非例各加一个；
- 例题梯度加密：在原梯度的台阶之间补级（通常在补全题↔变式、变式↔综合之间）；
- 相邻概念辨析：与最易混的概念给 `| 概念 A | 概念 B | 关键差异 |` 对比表；
- 误区扩充：补 1-2 条深挖才暴露的误区（同样 `[!warning]`）；
- 自测加密：加 2 道更有区分度的题（优先变式 / 迁移 / 误区类，不重复原自测），同样标 `【题型·难度】`，答案照常用 `> [!success]- 答案` 折叠并写关键步骤 / 依据。
要点：深挖篇的「本节地图」必须写清与原笔记的分工——原笔记管「学会」，深挖篇管「学透」；新增内容若是网络补全，标注规则不变（§7.4）。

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

## 11 设计依据速查（各规则为什么是这样；写作时不必看，遇到规则没覆盖的新情境或需要质疑/迁移规则时再查）

| 规则 | 机制（一句话） | 出处 |
| --- | --- | --- |
| 本节地图（先行组织者） | 先给上位结构显著提高后续材料的保持与理解 | Ausubel 1960 |
| example-first / 正例+非例 | 概念由样例驱动形成，先建立意象再落地符号 | 反自学设计总结·现象 B |
| 例题梯度 模仿→补全→变式→综合 | 补全题（fading）降低模仿到独立解题之间的台阶 | Atkinson et al. 2000；Renkl & Atkinson 2003 |
| 变式每次只改一个条件 | 单一变量对比让关键变化维度可辨 | Marton & Booth 1997（变异理论） |
| 自测题型多样（概念辨析 / 变式 / 迁移） | 单一题型只练识别，多样例空间（example space）才迁移 | Marton & Booth 1997；Rowland & Birkeland 2008 |
| 误区靶向题 | 针对前概念设题，逼出并纠正错误规则 | Taber 2000（前概念）；Hestenes et al. 1992（FCI） |
| 难度分层 + 挑战选做 + 折叠提示 | 专长逆转效应：新手要引导、进阶者要挑战；提示随能力淡出 | Kalyuga 2003；Kirschner et al. 2006 |
| 自测答案写关键步骤与依据 | 反馈说明为什么 / 下一步，比只报对错有效 | Hattie & Timperley 2007；Zimmerman 2002（自我调节学习） |
| 常见误区显式列出 | 迷思概念不点破会长期留存 | 反自学设计总结·现象 C |
| 内嵌自测 + 折叠答案 | 检索练习比重读记得牢（测试效应） | Roediger & Karpicke 2006 |
| 自测混入前章题 | 交错练习提高辨别与迁移 | Rohrer & Taylor 2007 |
| 错题标 ⚠、隔天重做 | 隔开时间重做比集中重做记得久（间隔效应） | Cepeda et al. 2006 |
| 00 总览概念关系图 | 知识结构外显帮助建立整体框架 | Novak & Cañas 2008 |
| 间隔复习建议 | 分散练习优于集中练习 | Cepeda et al. 2006 |
| 削减无谓负担 / 图文同处 | 工作记忆容量有限，注意分离产生无谓负荷 | Sweller 1988（认知负荷理论） |
| 实操步骤表精确可操作 | 程序性信息必须随用随取、完整精确 | van Merriënboer 4C/ID |
| 网络补全逐条标注、四档分级 | 来源可审计，防止幻觉静默混入正文 | 预设提示词利用率报告·标注规则 |
| 契约在 persona、配方在 SKILL | 常驻上下文只付契约的钱，细节按需载入 | 预设提示词利用率报告·方案 A/D |
| persona 体积预算 6K/9K | 指令密度越高模型遵守度越低 | 预设提示词利用率报告·规则预算 |
