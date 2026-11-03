# 旧版教材及 textbook_unit_range 数据迁移说明（不上传 PDF 到 Supabase）

新系统只把资料元数据和单元范围放在 Supabase。原始 PDF 必须留在你的 OCR 电脑 `backend/local_pdfs/<document_id>/source.pdf`。

## 1. 从旧 Supabase 导出 CSV

在旧 Supabase Dashboard → Table Editor 中，分别打开旧 `textbooks` 表和 `textbook_unit_range` 表，导出 CSV。若活动本、教师指南有各自的资料表或 range 表，也分别导出。请先保留原表，不要删除。

## 2. 在新系统建立资料元数据记录

对18本资料，逐本在“登记研究资料”填写：资料类型、年级、标题、版次和旧系统 `doc_id`。**这一步不需要选择 PDF，也不会上传文件。** 也可使用 `scripts/import_legacy_documents.py` 批量导入 metadata CSV。`legacy_doc_id` 要与旧表 `doc_id` 完全一致。

## 3. 导入旧页码—单元范围

在“单元页码映射”上传旧 CSV：

- CSV 应包含 `range_id,doc_id,start_pdf_page,end_pdf_page,unit_name,created_at`。
- 若一份 CSV 没有 `source_type`，在页面下拉框选择该 CSV 对应的类别。
- 课本、活动本、教师指南分别导入。
- 系统按 `source_type + legacy_doc_id` 找到新 `documents.id`，将旧 `doc_id` 转成新 UUID 外键，旧 `range_id` 存入 `legacy_range_id`。

如果用命令行导入，可运行：

```powershell
python scripts\import_legacy_unit_ranges.py path\to\textbook_unit_range.csv --source-type textbook
python scripts\import_legacy_unit_ranges.py path\to\activity_book_unit_range.csv --source-type activity_book
python scripts\import_legacy_unit_ranges.py path\to\teacher_guide_unit_range.csv --source-type teacher_guide
```

## 4. 把原始 PDF 附加到本机

启动本机 PDF 接收 API 后，在新系统“登记研究资料”页的“为已登记资料附加／重新附加本机 PDF”区域，选择对应记录及 PDF。系统会把 PDF 写入本机 `backend/local_pdfs/<document_id>/source.pdf`，读取总页数并写入 Supabase `documents.page_count`。文件不会进入 Supabase Storage。

## 5. OCR 页数和单元匹配

每次 OCR 都建立新的 `ocr_runs`，每个 PDF 页写入一条 `ocr_pages` 记录，记录 `page_number`、文本、Markdown、版面坐标及自动匹配出的 `unit_name`。`documents.page_count` 是 PDF 总页数；`documents.ocr_page_count` 是最近一次成功 OCR 实际处理的页数。
