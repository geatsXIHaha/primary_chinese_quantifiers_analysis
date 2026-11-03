# Windows 新电脑完整安装清单

请按顺序做，不需要安装 Supabase CLI，也不需要把 PDF 上传到 Supabase。

## 1. 安装基础软件

- Python 3.12 64-bit（CPU 安装；GPU 安装用 Python 3.11）
- Node.js 24 LTS 64-bit
- NVIDIA 显卡驱动（如果使用 GPU OCR）
- Git for Windows（需要 Vercel/GitHub 时才安装）

新开 PowerShell，运行：

```powershell
py -3.12 --version
node --version
npm --version
nvidia-smi
```

## 2. 解压项目

例如解压到：

`C:\Users\你的用户名\classifier_research_web_v3`

## 3. 创建 Supabase

1. 浏览器打开 https://supabase.com 并注册。
2. 创建新 Project，Region 选 Singapore，设置 Database Password。
3. Dashboard → SQL Editor → New query。
4. 打开项目 `supabase/migrations/001_initial_schema.sql`，复制全部 SQL 到 SQL Editor，按 Run。
5. Authentication → Users → Add user，创建自己的邮箱帐号。
6. 在 SQL Editor 执行下面的 SQL（将邮箱改成自己的）：

```sql
insert into public.profiles(id, email, role)
select id, email, 'admin'::public.user_role
from auth.users
where email = 'YOUR_LOGIN_EMAIL'
on conflict (id) do update
set email = excluded.email, role = 'admin'::public.user_role;
```

7. Settings → API Keys，复制 Project URL、Publishable key（`sb_publishable_...`）和 Secret key（`sb_secret_...`）。
8. 不要建立 Storage bucket；PDF 不放到 Supabase。

## 4. 放入你自己的3个 Excel

如果 Supabase 里已经有正确的 `curriculum_quantifiers`、`curriculum_points`、`dictionary_entries` 资料，跳过第4步和第7步。

把最新 Excel 放到项目 `seeds/`，覆盖同名模板：

- `curriculum_quantifiers_seed.xlsx`
- `curriculum_points_seed.xlsx`
- `dictionary_notes_28_seed.xlsx`

## 5. 安装 Python backend 和 PaddleOCR（CPU）

PowerShell：

```powershell
cd C:\Users\你的用户名\classifier_research_web_v3\backend
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\install_backend_windows_cpu.ps1
```

它会用 Python 3.12 创建 `backend/.venv` 并安装全部固定的 Python requirements、PaddlePaddle CPU 3.2.0、PaddleOCR PP-StructureV3 3.7.0，并执行环境检查。有 NVIDIA 显卡时可改用 `install_backend_windows_gpu.ps1`（Python 3.11，`PADDLE_DEVICE=gpu:0`）。

## 6. 配置独立 backend/.env

仍在 backend：

```powershell
Copy-Item .env.example .env
notepad .env
```

填入：

```env
SUPABASE_URL=https://你的项目ID.supabase.co
SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
SUPABASE_SECRET_KEY=sb_secret_...
KIMI_API_KEY=你的Kimi_API_Key
KIMI_URL=https://api.moonshot.ai/v1
KIMI_MODEL=你账户可用的Kimi模型ID
PADDLE_DEVICE=cpu
PADDLE_RENDER_DPI=160
PADDLE_USE_DOC_ORIENTATION=true
PADDLE_USE_DOC_UNWARPING=false
PADDLE_USE_TEXTLINE_ORIENTATION=false
LOCAL_WORKER_CORS_ORIGINS=http://localhost:3000,http://127.0.0.1:3000
MAX_LOCAL_PDF_MB=2048
WORKER_POLL_SECONDS=3
```

检查：

```powershell
.\.venv\Scripts\Activate.ps1
python check_environment.py
```

## 7. 导入三个 Excel 到 Supabase

回到项目根目录：

```powershell
cd ..
.\backend\.venv\Scripts\python.exe scripts\seed_supabase.py
```

检查网页中是否出现28个量词和相应的年级—单元关系。词典资料先是待审核。

## 8. 迁移已有的教材和单元范围

你原来的 `textbook_unit_range` CSV 表头可以直接使用：

`range_id,doc_id,start_pdf_page,end_pdf_page,unit_name,created_at`

先在网页“登记研究资料”中创建18本资料的记录：课本6本、活动本6本、教师指南6本。每本填写资料类型、年级、标题、旧系统 `doc_id`。此时可以不选 PDF。

之后在“单元页码映射”分别上传：

- 课本 CSV：下拉选择课本。
- 活动本 CSV：下拉选择活动本。
- 教师指南 CSV：下拉选择教师指南。

点“匹配旧 doc_id 并导入单元范围”。系统会把旧 `doc_id` 匹配到新 `documents.id`，将旧 `range_id` 保存为 `legacy_range_id`。

## 9. 启动本机 PDF API 和 Worker

终端 A：

```powershell
cd C:\Users\你的用户名\classifier_research_web_v3\backend
.\.venv\Scripts\Activate.ps1
uvicorn main:app --host 127.0.0.1 --port 8765
```

终端 B：

```powershell
cd C:\Users\你的用户名\classifier_research_web_v3\backend
.\.venv\Scripts\Activate.ps1
python worker.py
```

## 10. 安装 React 前端

另开终端：

```powershell
cd C:\Users\你的用户名\classifier_research_web_v3\frontend
Copy-Item .env.example .env.local
notepad .env.local
```

填入：

```env
NEXT_PUBLIC_SUPABASE_URL=https://你的项目ID.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
NEXT_PUBLIC_LOCAL_WORKER_URL=http://127.0.0.1:8765
```

然后：

```powershell
npm install
npm run dev
```

浏览器打开 http://localhost:3000，以刚刚创建并提升为 admin 的邮箱登录。

## 11. PDF 与单元页码的关系

- PDF 总页数写入 `documents.page_count`。
- OCR 每处理完成一页就写入 `ocr_pages.page_number`，页码从1开始。
- `documents.ocr_page_count` 保存已处理页数，执行过程中逐页更新。
- OCR 根据 `textbook_unit_ranges.start_pdf_page/end_pdf_page` 识别所属 `unit_name`。
- PDF 原始文件仅保存在本机 `backend/local_pdfs/<document_id>/source.pdf`，不会上传 Supabase。

建议先选每类资料3–5页测试版面和单元匹配，再运行整册 OCR。

## 12. Vercel（后续再做）

Vercel Root Directory 选择 `frontend/`，只配置：

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`

不要配置 Supabase Secret key 或 Kimi key 到 `NEXT_PUBLIC_*`。如果部署后的浏览器不能访问你本机 Worker，请使用 http://localhost:3000 本机前端附加 PDF；Vercel 仍可查看 Supabase 中的图表和已保存结果。
