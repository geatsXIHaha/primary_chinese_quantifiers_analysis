# 马来西亚小学华文量词研究系统｜React Web v3

这是独立于 Streamlit v10 的新项目。前端使用 Next.js/React，可部署到 Vercel；Supabase 只保存数据库记录、登录帐号、OCR 结果和审核记录；**原始 PDF 不会上传到 Supabase，也不会建立 Supabase Storage bucket**。原始 PDF 必须放在运行 PaddleOCR 的那台电脑本机，由本地 Python API 接收并保存。

本系统的规范依据固定为 **《汉语量词大词典》**。系统包含三类语料：课本、活动本、教师指南。每一条教材量词使用是一行；LLM 建议、人工确认、词典规范建议和规范最终判断彼此分开保存。

> 所有依赖、Python 虚拟环境和环境变量都独立在本项目中。不会读取或复用 v10、其他项目或上一级目录的 `.env`。

---

# A. 第一次安装前先准备

## 1. 电脑软件

建议在 Windows 10/11 64-bit 上安装：

1. **Python 3.12 64-bit**（CPU 安装脚本）或 Python 3.11（GPU 安装脚本）：安装时勾选 `Add Python to PATH`。安装脚本会建立本项目自己的 `backend/.venv`。
2. **Node.js 24 LTS 64-bit**：用于 React / Next.js 前端。Next.js 16 的最低要求是 Node.js 20.9；本项目说明以 Node 24 LTS 为稳定安装基线。
3. **Git for Windows**：只有要把前端推到 GitHub 并部署 Vercel 才需要。
4. **NVIDIA 显卡驱动**（仅限有 NVIDIA 显卡、使用 GPU 安装脚本时）：使用 PaddlePaddle GPU CUDA 12.6 wheel。请先运行 `nvidia-smi` 确认显卡和驱动正常。没有显卡请用 CPU 安装脚本。

打开新的 PowerShell，检查：

```powershell
py -3.12 --version
node --version
npm --version
git --version
nvidia-smi
```

如果电脑没有 NVIDIA GPU，或者 `nvidia-smi` 无法运行，请使用 `install_backend_windows_cpu.ps1`（见 D 节），不要执行 GPU 安装脚本。Paddle 官方 CUDA 12.6 wheel 对 Windows NVIDIA 驱动有最低版本要求；请以官方安装页对当前 GPU/驱动的说明为准。

## 2. 下载并解压项目

把 `classifier_research_web_v3.zip` 解压到一个固定目录，例如：

```text
C:\Users\你的用户名\classifier_research_web_v3
```

解压后应看到：

```text
classifier_research_web_v3/
  backend/
  frontend/
  seeds/
  scripts/
  supabase/
  README_zh.md
```

不要把整个项目放在 v10 文件夹里面。也不要复制 v10 的 `.env`、`.venv`、`data/research.sqlite3` 或 `node_modules` 进来。

---

# B. 先建立 Supabase（不需要安装 Supabase CLI）

Supabase 是云端 PostgreSQL 数据库和登录服务。你没有 Supabase 项目时，先在浏览器创建一次即可。本项目不使用 Supabase Storage，**不用创建 Storage bucket，也不用把课本 PDF 放进 Supabase**。

## 第1步：注册并创建 Supabase Project

1. 打开 <https://supabase.com>，注册／登录。
2. 选择创建新 Project。
3. Project name 可填写 `classifier-research`。
4. Region 建议选择 Singapore。
5. 设置 Database Password，并妥善保管。
6. 等待 Project 建立完成，进入该 Project 的 Dashboard。

## 第2步：执行数据库初始化 SQL

1. 在左侧选择 **SQL Editor**。
2. 点击 **New query**。
3. 在电脑打开本项目文件：

   `supabase/migrations/001_initial_schema.sql`

4. 全选并复制文件内容，粘贴进 Supabase SQL Editor。
5. 点击 **Run**。
6. 等待执行成功。

这个 SQL 会建立本项目需要的资料表、量词表、单元范围表、OCR 页记录、候选实例、词典注释、审核资料、任务队列、权限规则和统计函数。它不会建立 Storage bucket。

执行后可以用以下 SQL 检查主要表是否存在：

```sql
select tablename, rowsecurity
from pg_tables
where schemaname = 'public'
order by tablename;
```

应能找到例如：

- `profiles`
- `curriculum_quantifiers`
- `curriculum_points`
- `documents`
- `textbook_unit_ranges`
- `ocr_runs`
- `ocr_pages`
- `occurrence_candidates`
- `dictionary_entries`
- `jobs`

这些表应启用 Row Level Security（RLS）。

**重要：** 如果这是你第一次创建本项目数据库，只执行 `001_initial_schema.sql`。`002_legacy_document_ids.sql` 是给已经运行过早期 React Web schema、需要补充旧 ID 字段的数据库使用的，不要在全新数据库重复执行它。

如果你有旧版 v10 的 `textbooks` 或 `textbook_unit_range` 表，它们可以留在旧 Supabase 项目中；本项目的新数据库使用新的 `documents` 和 `textbook_unit_ranges` 表，之后通过 CSV 迁移资料，不会要求你删除旧资料。

## 第3步：创建第一个登入帐号并设为 Admin

1. Supabase Dashboard 左侧打开 **Authentication → Users**。
2. 点击 Add user / Create user，输入你的邮箱和密码。
3. 创建完成后，复制你刚才使用的邮箱。
4. 回到 **SQL Editor → New query**，执行下面 SQL，把邮箱替换成你的登入邮箱：

```sql
insert into public.profiles(id, email, role)
select id, email, 'admin'::public.user_role
from auth.users
where email = 'YOUR_LOGIN_EMAIL'
on conflict (id) do update
set email = excluded.email,
    role = 'admin'::public.user_role;
```

5. 点击 Run。这样你的帐号成为 Admin，可以进入管理页面。

之后新注册的用户默认是 `viewer`。只有 `editor` 和 `admin` 可以上传资料、运行 OCR/LLM、修改及审核研究资料。

## 第4步：复制 Supabase URL 和 API Keys

在 Supabase Dashboard：

1. 打开 **Settings → API Keys**（或 Project 的 Connect 页面）。
2. 复制 **Project URL**。
3. 复制 **Publishable key**，通常以 `sb_publishable_` 开头。
4. 复制 **Secret key**，通常以 `sb_secret_` 开头。

本项目使用新式 publishable/secret keys：

- Publishable key 放在前端；它不是管理员密钥，数据库 RLS 仍然会限制权限。
- Secret key 只放在本地 Python backend，拥有较高权限，绝对不要放进 `NEXT_PUBLIC_` 变量、前端代码、GitHub 或截图。

不要把任何密钥发到聊天或公开地方。Supabase 正逐步淘汰旧式 `anon` / `service_role` keys，新的项目建议直接使用 publishable / secret keys。

---

# C. 放入你修改过的三个 Excel

> **如果 Supabase 里已经有 `curriculum_quantifiers`、`curriculum_points`、`dictionary_entries` 的正确资料（例如你已直接在 Supabase 导入），可以跳过 C 节和 E 节。** `seeds/` 只给 `scripts/seed_supabase.py` 使用；Worker 运行时直接读取 Supabase，不读取 `seeds/`。

打开项目里的 `seeds/` 文件夹。用你最新修改的 Excel 覆盖以下三个同名模板：

1. `curriculum_quantifiers_seed.xlsx`：28个量词，一词一行。
2. `curriculum_points_seed.xlsx`：三栏 `年级、单元、量词`；每个年级—单元—量词组合一行。同一个量词出现在多个年级／单元时可以重复出现。
3. `dictionary_notes_28_seed.xlsx`：至少有 `量词、注释原文、词典页码`；建议另有 `词典版次`。

请使用上述文件名覆盖模板，不要把文件放在别的文件夹。也可以放同名 CSV，但如果 `.xlsx` 和 `.csv` 同时存在，导入脚本优先读取 `.xlsx`。

**词典来源已固定为《汉语量词大词典》**。种子导入只会建立词典注释草稿，不会自动把注释或规范规则标记为已审核。

---

# D. 安装所有 Python backend dependencies 和本地 PaddleOCR（CPU 或 GPU）

这一步会在本项目内建立独立环境，不影响 v10。

## 第1步：运行安装脚本

打开 PowerShell，进入项目的 `backend` 文件夹。**没有 NVIDIA 显卡**（默认）：

```powershell
cd C:\Users\你的用户名\classifier_research_web_v3\backend
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\install_backend_windows_cpu.ps1
```

有 NVIDIA 显卡并已安装驱动时，改为运行 `.\install_backend_windows_gpu.ps1`（需要 Python 3.11，并在 `.env` 设 `PADDLE_DEVICE=gpu:0`）。

CPU 脚本会依次完成：

1. 使用 Python 3.12 创建 `backend/.venv`。
2. 安装 `backend/requirements.txt` 中的 FastAPI、Supabase Python client、OpenAI 兼容 client（用于 Kimi）、PyMuPDF、Pandas、OpenPyXL、Pydantic Settings 等 backend 库。
3. 从 PyPI 安装 CPU 版 `paddlepaddle==3.2.0`（不需要 CUDA 或显卡驱动）。
4. 安装 `paddleocr[doc-parser]==3.7.0`，用于 PP-StructureV3 版面解析。
5. 运行 `check_environment.py` 检查 Python packages、Paddle 和 PPStructureV3 是否能导入。

CPU OCR 比 GPU 慢很多（每页可能需要数十秒），第一次运行还会下载模型文件。请先用少量页面测试，再处理全部资料。

安装完成后，Python 环境位置为：

`backend/.venv/`

不要在 v10 的 `.venv` 中执行这些命令。同一个 `.venv` 里不要同时安装 `paddlepaddle` 和 `paddlepaddle-gpu`。

## 第2步：创建本项目自己的 backend/.env

在 `backend` 文件夹执行：

```powershell
Copy-Item .env.example .env
notepad .env
```

将内容修改成你自己的值：

```env
SUPABASE_URL=https://你的项目ID.supabase.co
SUPABASE_PUBLISHABLE_KEY=sb_publishable_你的publishable_key
SUPABASE_SECRET_KEY=sb_secret_你的secret_key

KIMI_API_KEY=你的Kimi_API_Key
KIMI_URL=https://api.moonshot.ai/v1
KIMI_MODEL=你可用的Kimi模型ID

PADDLE_DEVICE=cpu
PADDLE_RENDER_DPI=160
PADDLE_USE_DOC_ORIENTATION=true
PADDLE_USE_DOC_UNWARPING=false
PADDLE_USE_TEXTLINE_ORIENTATION=false

LOCAL_WORKER_CORS_ORIGINS=http://localhost:3000,http://127.0.0.1:3000
MAX_LOCAL_PDF_MB=2048
WORKER_POLL_SECONDS=3
```

`KIMI_URL`：国际站用 `https://api.moonshot.ai/v1`，中国站用 `https://api.moonshot.cn/v1`，必须与你的 API Key 所属平台一致。`KIMI_MODEL` 必须填写你 Kimi 账户可用的模型 ID（分类、规范比对、词典总结都使用这个模型）。不要把 API Key 发给别人。

## 第3步：激活环境并再检查一次

仍在 `backend` 文件夹：

```powershell
.\.venv\Scripts\Activate.ps1
python check_environment.py
```

检查结果应包含 Paddle 版本和 `PPStructureV3 import: OK`。CPU 安装时 `CUDA support: False` 是正常的。GPU 安装时如果 CUDA support 为 False 或 GPU device count 失败，先停止，不要开始 2,000 页 OCR；先核对 NVIDIA 驱动和 Paddle 安装。

---

# E. 初始化 Supabase 里的28个量词与词典资料

先确认：

- 已执行 `001_initial_schema.sql`。
- 三个最新 Excel 已放入 `seeds/`。
- `backend/.env` 已填好 Supabase URL 和 Secret key。

打开一个 PowerShell，回到项目根目录：

```powershell
cd C:\Users\你的用户名\classifier_research_web_v3
.\backend\.venv\Scripts\python.exe scripts\seed_supabase.py
```

该脚本会：

1. 导入28个不同量词。
2. 导入所有年级—单元—量词对应关系（例如35条关系仍然是28个量词）。
3. 导入《汉语量词大词典》的原始注释和页码，设为待审核。
4. 对已存在但尚未审核的同一词头／页码草稿更新为 Excel 最新内容；不会覆盖已经人工审核通过的词典资料。

导入后在网页管理页面检查“教材必教语法量词”和“词典资料审核”。

---

# F. 怎样把你已有的教材、活动本、教师指南与单元范围资料放进 Supabase

## 最重要的区别：PDF 不放进 Supabase

这套系统会把两类东西分开：

**Supabase 保存：**
- 每本资料的名称、类型、年级、版本、旧 `doc_id`。
- PDF 总页数 `page_count`。
- 已完成 OCR 的页数 `ocr_page_count`。
- `textbook_unit_ranges` 的 PDF 起止页和单元名称。
- 每页 OCR 的文字、Markdown、版面坐标和页码。
- 量词候选、LLM 建议、人工审核及规范判断。

**你的电脑保存：**
- 原始 PDF，路径是 `backend/local_pdfs/<document_id>/source.pdf`。

因此，原始 PDF 不会上传到 Supabase，也不需要建立 Storage bucket。但要执行 OCR，PDF 必须先从浏览器发送到你自己的本机 Python 接收 API，存放在电脑磁盘上。这个本机传送不是上传到 Supabase。

## 第1步：先在新系统登记18本资料的元数据

启动前端后，登录 Admin 帐号，进入管理页面的“登记研究资料”。六个年级分别登记：

- 6本课本：`source_type=textbook`
- 6本活动本：`source_type=activity_book`
- 6本教师指南：`source_type=teacher_guide`

每一本至少填写：资料类型、年级、标题、版次。**旧系统 `doc_id` 一栏要填写原表对应的 ID，且必须完全一致。**

登记资料时 PDF 是可选的。你可以先不选择 PDF，只创建记录和映射。也可以之后再附加本机 PDF。

如果你已有旧 `textbooks` 等表的 CSV，可以使用 `scripts/import_legacy_documents.py` 批量导入资料元数据（仅导元数据、不导 PDF）：

```powershell
.\backend\.venv\Scripts\python.exe scripts\import_legacy_documents.py path\to\legacy_documents.csv --source-type textbook
```

CSV 至少需要 `doc_id,source_type,grade,title`；如果每种资料分别一个 CSV，也可以省略 `source_type`，在命令中选择类别。活动本和教师指南分别运行一次，`--source-type` 改成 `activity_book` 或 `teacher_guide`。

## 第2步：导入你现有的 textbook_unit_range 数据

你现有的表头是：

| range_id | doc_id | start_pdf_page | end_pdf_page | unit_name | created_at |
|---|---|---|---|---|---|

新系统目标表为 `textbook_unit_ranges`，列为：

| 新系统字段 | 旧字段来源 | 说明 |
|---|---|---|
| `document_id` | 通过 `doc_id` 匹配 | 关联新系统 `documents.id` UUID |
| `start_pdf_page` | `start_pdf_page` | 原样保留 |
| `end_pdf_page` | `end_pdf_page` | 原样保留 |
| `unit_name` | `unit_name` | 原样保留 |
| `legacy_range_id` | `range_id` | 保留旧范围 ID，方便追踪 |
| `created_at` | `created_at` | 有效时间值会保留 |

新系统使用一张 `textbook_unit_ranges` 表，靠 `documents.source_type` 区分课本、活动本和教师指南，不需要建三张重复的单元表。

**推荐使用网页导入：**

1. 先完成上一小节的18本资料登记。
2. 在同一个管理页找到“单元页码映射”。
3. 选择“这份 CSV 属于”：课本。
4. 上传旧 `textbook_unit_range` CSV。
5. 点击“匹配旧 doc_id 并导入单元范围”。
6. 看页面提示的成功、未匹配和无效数量。
7. 活动本 CSV 选择“活动本”再导入；教师指南 CSV 选择“教师指南”再导入。

如果某 CSV 没有 `source_type`，页面下拉框选择的类型会应用于该 CSV。若 CSV 有 `source_type`，每行自己的类型会用于匹配。

匹配键为：`source_type + legacy_doc_id`。所以要先登记文件元数据，并且新系统中填写的旧 `doc_id` 必须和 CSV 完全一样。如果提示“找不到对应资料”，不要直接改范围页码；先回到资料登记，检查旧 ID 和资料类型。

**也可以用 Python 脚本导入：**

```powershell
.\backend\.venv\Scripts\python.exe scripts\import_legacy_unit_ranges.py path\to\textbook_unit_range.csv --source-type textbook
.\backend\.venv\Scripts\python.exe scripts\import_legacy_unit_ranges.py path\to\activity_book_unit_range.csv --source-type activity_book
.\backend\.venv\Scripts\python.exe scripts\import_legacy_unit_ranges.py path\to\teacher_guide_unit_range.csv --source-type teacher_guide
```

CSV 必须包含你原来的字段：`range_id,doc_id,start_pdf_page,end_pdf_page,unit_name,created_at`；`source_type` 可选。

## 第3步：确认页码范围正确

例如某本课本：

| PDF 页码起 | PDF 页码止 | 单元 |
|---:|---:|---|
| 1 | 18 | 单元一 |
| 19 | 32 | 单元二 |
| 33 | 49 | 单元三 |

请使用 PDF 阅读器中的**PDF 实际页序**，不是书本印刷页码。OCR 的第1页就是 PDF 文件里的第1页。Worker 会用 `page_number` 去找涵盖该页的范围，再把 `unit_name` 写进 OCR 页记录及每条量词候选。

## 第4步：把 PDF 附加到本机，而不是 Supabase

OCR 需要读取实际 PDF 页面，所以原文件必须存在运行 Worker 的电脑。

1. 在 `backend` 目录启动本机 PDF 接收 API（命令见下一节终端 A）。
2. 回到网页“登记研究资料”。
3. 对已登记的某本课本、活动本或教师指南，选择对应 PDF。
4. 点击“附加 PDF 到本机 Worker”。
5. 浏览器把 PDF 发送到 `http://127.0.0.1:8765`，本机 API 将文件存入 `backend/local_pdfs/<document_id>/source.pdf`。
6. 本机 API 读取 PDF 总页数，并把 `page_count`、文件名、checksum 和本机是否存在等 metadata 写入 Supabase。

界面会显示“PDF 已保存在本机，未上传到 Supabase”。如果关闭 Worker API 或换电脑，需要重新附加本地 PDF。

---

# G. 安装 React / Next.js 前端 dependencies

## 第1步：创建前端本地配置

打开另一个 PowerShell，进入项目 `frontend`：

```powershell
cd C:\Users\你的用户名\classifier_research_web_v3\frontend
Copy-Item .env.example .env.local
notepad .env.local
```

填写：

```env
NEXT_PUBLIC_SUPABASE_URL=https://你的项目ID.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_你的publishable_key
NEXT_PUBLIC_LOCAL_WORKER_URL=http://127.0.0.1:8765
```

这里不要写 Supabase Secret key，也不要写 Kimi API Key。

## 第2步：一次性下载所有前端依赖

仍在 `frontend` 文件夹：

```powershell
npm install
```

`npm install` 会根据 `frontend/package.json` 下载 Next.js、React、Supabase JS、Recharts、TypeScript 和类型包至 `frontend/node_modules`。不需要把这些 library 安装成 Windows 全局工具。

## 第3步：本机启动前端

```powershell
npm run dev
```

浏览器打开：<http://localhost:3000>

本机前端用于 PDF 附加到本机 Worker，也可以管理数据。等 Supabase 与 Worker 配置好后，主页会显示三张统计图表。

---

# H. 启动本机 API 与 OCR Worker（需要两个 PowerShell 终端）

请确认 `backend/.env` 已设置，并且本机 PDF 存放目录可用。

## 终端 A：本机 PDF 接收 API

```powershell
cd C:\Users\你的用户名\classifier_research_web_v3\backend
.\.venv\Scripts\Activate.ps1
uvicorn main:app --host 127.0.0.1 --port 8765
```

看到 Uvicorn 正常启动后保持窗口运行。这个 API 只将浏览器选中的 PDF 存到本机硬盘，不会上传 Supabase。

## 终端 B：任务 Worker

另开一个 PowerShell：

```powershell
cd C:\Users\你的用户名\classifier_research_web_v3\backend
.\.venv\Scripts\Activate.ps1
python worker.py
```

Worker 会从 Supabase 任务队列领取 OCR／LLM 工作。电脑关机或这两个进程关闭时，任务会暂停；已存进 Supabase 的 OCR 文字和审核资料不会因此消失。

## OCR 页数怎样保存？

- 附加 PDF 时，本机 API 会先读取 PDF 页数，保存到 `documents.page_count`。
- 每次 OCR 会建立一个 `ocr_runs`。
- 每个处理完成的 PDF 页会写入一行 `ocr_pages`，其 `page_number` 从1开始，`unit_name` 根据 `textbook_unit_ranges` 自动匹配。
- `documents.ocr_page_count` 保存最近一次 OCR 实际完成的页数。
- 如果 PDF 共300页，成功处理300页，通常 `page_count=300`、`ocr_page_count=300`。

2,000页文件建议先用每种版面抽查3–5页，确认阅读顺序、跨栏段落和表格，再分册／分文件执行正式 OCR。

---

# I. 把28个量词和词典资料真正导入后再运行研究分析

按这个顺序：

1. Supabase SQL 初始化（B节）。
2. 放入最新三个 Excel（C节）。
3. 安装 Python backend 与 GPU（D节）。
4. 填写 backend `.env`（D节）。
5. 执行 `scripts/seed_supabase.py`（E节）。
6. 建立18本资料的 metadata 并导入页码—单元映射（F节）。
7. 附加本机 PDF、启动 OCR API 和 Worker（H节）。
8. 在网页触发 OCR 任务，先抽样核对。
9. 对三类量词总汇运行 LLM 分类，人工审核是否量词、中心语及分类。
10. 审核《汉语量词大词典》原文、简洁版注释、例证及规则。
11. 运行词典规范对照建议，再由人工确认最终 TRUE / FALSE / 待确认。
12. 查看三张统计图和导出表格。

人工确认字段与 AI 建议分开存放。刷新 OCR 或重新运行 LLM 不应覆盖人工审核字段。词典注释未审核时不会作为正式规范证据；证据不足不能自动判 FALSE。

---

# J. 部署到 Vercel（让其他人在线审核）

部署后，其他审核员用浏览器打开 Vercel 网址登录，就能在“AI 结果批量确认”等页面确认结果。网站直接读写 Supabase，所以他们确认的内容和本机看到的是同一份数据。

**哪些在线上，哪些仍在本机：**

| 部分 | 位置 | 说明 |
|---|---|---|
| 网站（`frontend/`） | Vercel | `git push` 后自动重新部署 |
| 数据库、登录 | Supabase | 不变 |
| PDF、读取教材、Kimi 分析 | 本机 `worker.py` | 线上用户点“运行 LLM”等按钮只是建立任务；本机 Worker 开着时才会执行 |
| 上传 PDF | 本机 `http://localhost:3001` | 浏览器要连回本机 `127.0.0.1:8765`，在 Vercel 网站上上传会失败（这是预期的） |

## 第1步：推送到 GitHub（只需一次）

在 GitHub 新建一个 **Private** 仓库（不要勾选添加 README），然后在项目根目录：

```powershell
cd C:\Users\guanzhe\classifier_research_web_v3
git init -b main
git add .
git status          # 检查：不应出现 .env、.env.local、.pdf、.venv、node_modules
git commit -m "Initial commit"
git remote add origin https://github.com/你的帐号/你的仓库.git
git push -u origin main
```

`.gitignore` 已排除密钥（`.env`、`.env.local`）、PDF、`backend/.venv`、`node_modules`、`.next` 和含词典原文的 `supabase/import_data/dictionary_*.json`。

## 第2步：在 Vercel 导入（只需一次）

1. 用 GitHub 帐号登入 https://vercel.com → **Add New… → Project** → 选这个仓库 → **Import**。
2. **Root Directory** 点 Edit，选 `frontend`。Framework 会自动识别为 Next.js，Build Command 保持默认。
3. 展开 **Environment Variables**，填两项（值和 `frontend/.env.local` 里的一样）：
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
4. 点 **Deploy**。完成后得到网址，例如 `https://xxx.vercel.app`。

**不要**把 `SUPABASE_SECRET_KEY`、`KIMI_*` 放进 Vercel；网站不需要它们，它们只在本机 `backend/.env`。

之后每次 `git add . ; git commit -m "说明" ; git push`，Vercel 会自动重新部署（约 1 分钟）。

## 第3步：为审核员建立帐号

本系统不开放公开注册。为每位审核员：

1. Supabase → **Authentication → Users → Add user → Create new user**：填邮箱和密码，勾选 **Auto Confirm User**。
2. Supabase → **SQL Editor**，把他设为可审核的 editor（新帐号默认是只能看图表的 viewer）：

```sql
update public.profiles set role = 'editor' where email = '审核员邮箱';
```

editor 可以审核、编辑和建立任务；删除资料和清除读取结果只限 admin。把网址、邮箱和密码私下发给审核员即可。

---

# K. 常见问题

### 1. Supabase 是否要安装在电脑？

不需要。Supabase 是云端项目。你只需浏览器建立 Project、执行 SQL、复制 URL 和 API keys。

### 2. 是否需要 Supabase CLI 或 PostgreSQL 安装包？

初次部署不需要。Supabase SQL Editor 和本项目 Python client 足够。

### 3. 原始 PDF 会不会进入 Supabase？

不会。数据库仅存资料 metadata、总页数、OCR 页数、单元范围和 OCR 输出。原始 PDF 留在本机 `backend/local_pdfs/`。请自己备份这个目录。

### 4. OCR 页码为什么要和单元范围一样？

映射表的起止页必须使用 PDF 页序。例如 PDF 第20–35页属于单元二，OCR 页 `page_number=22` 时就会标记为“单元二”。不要混用课本印刷页码。

### 5. 能否先导入页码映射，之后再附加 PDF？

可以。先登记资料 metadata，导入 `textbook_unit_ranges`；之后附加本机 PDF。只有映射已存在且 PDF 在本机，才能启动该资料 OCR。

### 6. OCR 是否按页收费？

本项目使用本地 PaddleOCR，不调用 Azure Document Intelligence，也没有按页云端 OCR 费用。运算需要本机 GPU、磁盘空间和电力；第一次运行会下载模型文件。

---

# L. 当前测试范围

本项目在打包前完成 Python 静态编译、候选提取测试及 PP-StructureV3 适配器模拟测试。由于没有你的 Supabase 项目密钥、Kimi API key 和 Windows NVIDIA GPU，不能在此处真实执行 Supabase 初始化、GPU 推理或 Vercel 生产构建。请按本说明先用少量页面完成端到端测试，再处理全部约2,000页资料。

官方参考：
- Supabase API keys：<https://supabase.com/docs/guides/getting-started/api-keys>
- Supabase import data：<https://supabase.com/docs/guides/database/import-data>
- Next.js installation：<https://nextjs.org/docs/app/getting-started/installation>
- Node.js release schedule：<https://github.com/nodejs/Release>
- PaddlePaddle GPU install：<https://www.paddlepaddle.org.cn/install/quick>
- PaddleOCR install：<https://www.paddleocr.ai/latest/en/version3.x/installation.html>
- PaddleOCR PP-StructureV3：<https://www.paddleocr.ai/latest/en/version3.x/pipeline_usage/PP-StructureV3.html>
