"use client";
import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/browser";

type Doc = { id: string; legacy_doc_id?: string; title: string; grade: string; source_type: string };
type Range = { id: string; document_id: string; start_pdf_page: number; end_pdf_page: number; unit_name: string; legacy_range_id?: string };
const sourceNames: Record<string, string> = { textbook: "课本", activity_book: "活动本", teacher_guide: "教师指南", dictionary: "词典" };

function parseCsv(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell.trim()); cell = ""; }
    else if (ch === "\n") { row.push(cell.trim()); if (row.some(v => v !== "")) rows.push(row); row = []; cell = ""; }
    else if (ch !== "\r") cell += ch;
  }
  row.push(cell.trim()); if (row.some(v => v !== "")) rows.push(row);
  return rows;
}
const norm = (value: string) => value.trim().toLowerCase().replace(/[\s_（）()\-]/g, "");

export default function UnitRangeEditor({ refreshKey = 0, onMappingsChange }: { refreshKey?: number; onMappingsChange?: () => void }) {
  const [docs, setDocs] = useState<Doc[]>([]);
  const [ranges, setRanges] = useState<Range[]>([]);
  const [docId, setDocId] = useState("");
  const [start, setStart] = useState("1");
  const [end, setEnd] = useState("1");
  const [unit, setUnit] = useState("");
  const [message, setMessage] = useState("");
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importSource, setImportSource] = useState("textbook");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<Range | null>(null);
  const supabase = useMemo(() => createClient(), []);

  async function load() {
    const { data, error } = await supabase.from("documents").select("id,legacy_doc_id,title,grade,source_type").order("created_at", { ascending: false });
    if (error) { setMessage(`读取资料失败：${error.message}`); return; }
    const next = ((data || []) as Doc[]).filter(d => d.source_type !== "dictionary");
    setDocs(next);
    if (!docId && next.length) setDocId(next[0].id);
  }
  async function loadRanges(id: string) {
    if (!id) { setRanges([]); return; }
    const { data, error } = await supabase.from("textbook_unit_ranges").select("*").eq("document_id", id).order("start_pdf_page");
    if (error) setMessage(`读取单元范围失败：${error.message}`);
    else setRanges((data || []) as Range[]);
  }
  useEffect(() => { void load(); }, [refreshKey]);
  useEffect(() => { void loadRanges(docId); }, [docId, refreshKey]);

  async function add() {
    if (!docId || !unit.trim() || Number(start) < 1 || Number(end) < Number(start)) { setMessage("请检查资料、页码和单元名称。"); return; }
    const { error } = await supabase.from("textbook_unit_ranges").upsert({ document_id: docId, start_pdf_page: Number(start), end_pdf_page: Number(end), unit_name: unit.trim() }, { onConflict: "document_id,start_pdf_page,end_pdf_page" });
    if (error) setMessage(error.message);
    else { setMessage("单元页码映射已保存。"); setUnit(""); await loadRanges(docId); onMappingsChange?.(); }
  }
  async function remove(r: Range) {
    if (!window.confirm(`删除页码范围 ${r.start_pdf_page}–${r.end_pdf_page}「${r.unit_name}」？
已读取的候选不受影响，但之后重新读取这些页时将标为“单元未标注”。`)) return;
    const { error } = await supabase.from("textbook_unit_ranges").delete().eq("id", r.id);
    setMessage(error ? `删除失败：${error.message}` : "✓ 已删除该映射。"); await loadRanges(docId); onMappingsChange?.();
  }
  async function saveEdit() {
    if (!editing) return;
    if (!editing.unit_name.trim() || editing.start_pdf_page < 1 || editing.end_pdf_page < editing.start_pdf_page) { setMessage("请检查页码和单元名称。"); return; }
    const { error } = await supabase.from("textbook_unit_ranges").update({ start_pdf_page: editing.start_pdf_page, end_pdf_page: editing.end_pdf_page, unit_name: editing.unit_name.trim() }).eq("id", editing.id);
    if (error) { setMessage(`保存失败：${error.message}`); return; }
    setMessage("✓ 已更新该映射。之后重新读取的页面将使用新的单元名称。"); setEditing(null); await loadRanges(docId); onMappingsChange?.();
  }

  async function importLegacyCsv() {
    if (!importFile) { setMessage("请先选择旧 textbook_unit_range CSV 文件。"); return; }
    setBusy(true); setMessage("正在核对 doc_id 并导入单元范围…");
    try {
      const rows = parseCsv(await importFile.text());
      if (rows.length < 2) throw new Error("CSV 没有数据行。");
      const headers = rows[0].map(norm);
      const idx = (names: string[]) => headers.findIndex(h => names.includes(h));
      const rangeIdx = idx(["rangeid", "id"]);
      const docIdx = idx(["docid", "documentid", "textbookid"]);
      const startIdx = idx(["startpdfpage", "startpage", "pdfstartpage"]);
      const endIdx = idx(["endpdfpage", "endpage", "pdfendpage"]);
      const unitIdx = idx(["unitname", "unit", "unitlabel"]);
      const createdIdx = idx(["createdat"]);
      const sourceIdx = idx(["sourcetype", "materialtype"]);
      if ([docIdx, startIdx, endIdx, unitIdx].some(x => x < 0)) {
        throw new Error("CSV 必须包含 doc_id、start_pdf_page、end_pdf_page、unit_name；可选 range_id、created_at、source_type。");
      }
      const byLegacy = new Map<string, Doc>();
      const byId = new Map<string, Doc>();
      for (const d of docs) {
        byId.set(d.id, d);
        if (d.legacy_doc_id) byLegacy.set(`${d.source_type}|${String(d.legacy_doc_id)}`, d);
      }
      const payloads: any[] = [];
      const missing: string[] = [];
      const invalid: string[] = [];
      for (let i = 1; i < rows.length; i++) {
        const r = rows[i];
        const legacyDocId = (r[docIdx] || "").trim();
        const rowSource = sourceIdx >= 0 && r[sourceIdx] ? r[sourceIdx].trim() : importSource;
        const sourceType = ({ "教材": "textbook", "课本": "textbook", "活动本": "activity_book", "教师指南": "teacher_guide" } as Record<string, string>)[rowSource] || rowSource;
        const doc = byId.get(legacyDocId) || byLegacy.get(`${sourceType}|${legacyDocId}`);
        if (!doc) { missing.push(`CSV第${i + 1}行 doc_id=${legacyDocId}（${sourceNames[sourceType] || sourceType}）`); continue; }
        const startPage = Number(r[startIdx]), endPage = Number(r[endIdx]);
        const unitName = (r[unitIdx] || "").trim();
        if (!Number.isInteger(startPage) || !Number.isInteger(endPage) || startPage < 1 || endPage < startPage || !unitName) {
          invalid.push(`CSV第${i + 1}行：页码或 unit_name 无效`); continue;
        }
        const item: any = {
          document_id: doc.id,
          start_pdf_page: startPage,
          end_pdf_page: endPage,
          unit_name: unitName,
          legacy_range_id: rangeIdx >= 0 ? (r[rangeIdx] || "").trim() : "",
        };
        const created = createdIdx >= 0 ? (r[createdIdx] || "").trim() : "";
        if (created && !Number.isNaN(Date.parse(created))) item.created_at = new Date(created).toISOString();
        payloads.push(item);
      }
      let saved = 0;
      for (let i = 0; i < payloads.length; i += 100) {
        const { error } = await supabase.from("textbook_unit_ranges").upsert(payloads.slice(i, i + 100), { onConflict: "document_id,start_pdf_page,end_pdf_page" });
        if (error) throw new Error(`导入第 ${i + 1} 条起的批次失败：${error.message}`);
        saved += payloads.slice(i, i + 100).length;
      }
      setMessage(`导入完成：${saved} 条单元范围已写入 Supabase。${missing.length ? `未找到对应资料 ${missing.length} 条（请先在系统登记 PDF，并填写相同的旧 doc_id）。` : "所有 doc_id 均已匹配。"}${invalid.length ? `无效记录 ${invalid.length} 条。` : ""}${missing.length || invalid.length ? ` 示例：${[...missing, ...invalid].slice(0, 4).join("；")}` : ""}`);
      await loadRanges(docId); onMappingsChange?.();
    } catch (e: any) { setMessage(`导入失败：${e?.message || e}`); }
    finally { setBusy(false); }
  }

  return <div className="panel stack">
    <h2>单元页码映射</h2>
    <p className="muted">课本、活动本和教师指南共用这张映射表。每一份 PDF 都独立设置页码范围；OCR 会按 PDF 页码自动写入所属单元。</p>
    <label>选择资料<select className="input" value={docId} onChange={e => setDocId(e.target.value)}>{docs.map(d => <option key={d.id} value={d.id}>{sourceNames[d.source_type] || d.source_type}｜{d.grade || "—"}｜{d.title}｜旧ID：{d.legacy_doc_id || "未设置"}</option>)}</select></label>
    <div className="form-grid"><label>起始 PDF 页码<input className="input" type="number" min="1" value={start} onChange={e => setStart(e.target.value)} /></label><label>结束 PDF 页码<input className="input" type="number" min="1" value={end} onChange={e => setEnd(e.target.value)} /></label><label>单元名称<input className="input" value={unit} onChange={e => setUnit(e.target.value)} placeholder="例如：单元一" /></label></div>
    <button className="button" onClick={add}>添加／更新页码范围</button>
    <div className="table-wrap"><table><thead><tr><th>PDF 页码范围</th><th>单元名称</th><th>旧 range_id</th><th></th></tr></thead><tbody>{ranges.map(r => editing?.id === r.id
      ? <tr key={r.id}><td><div className="row" style={{ flexWrap: "nowrap" }}><input className="input" style={{ width: 72 }} type="number" min={1} value={editing.start_pdf_page} onChange={e => setEditing({ ...editing, start_pdf_page: Number(e.target.value) })} />–<input className="input" style={{ width: 72 }} type="number" min={1} value={editing.end_pdf_page} onChange={e => setEditing({ ...editing, end_pdf_page: Number(e.target.value) })} /></div></td><td><input className="input" value={editing.unit_name} onChange={e => setEditing({ ...editing, unit_name: e.target.value })} /></td><td>{r.legacy_range_id || "—"}</td><td><div className="row"><button className="button small" onClick={saveEdit}>✓ 保存</button><button className="button small secondary" onClick={() => setEditing(null)}>取消</button></div></td></tr>
      : <tr key={r.id}><td>{r.start_pdf_page}–{r.end_pdf_page}</td><td>{r.unit_name}</td><td>{r.legacy_range_id || "—"}</td><td><div className="row"><button className="button small secondary" onClick={() => setEditing(r)}>编辑</button><button className="button small danger" onClick={() => remove(r)}>删除</button></div></td></tr>)}</tbody></table></div>
    <hr />
    <h3>导入旧系统 textbook_unit_range CSV</h3>
    <p className="muted">适用于你已有的列：range_id、doc_id、start_pdf_page、end_pdf_page、unit_name、created_at。若 CSV 没有 source_type，请在下面选择这份 CSV 所属的教材类型；课本、活动本、教师指南分别导入即可。</p>
    <label>这份 CSV 属于<select className="input" value={importSource} onChange={e => setImportSource(e.target.value)}><option value="textbook">课本</option><option value="activity_book">活动本</option><option value="teacher_guide">教师指南</option></select></label>
    <label>旧单元范围 CSV<input className="input" type="file" accept=".csv,text/csv" onChange={e => setImportFile(e.target.files?.[0] || null)} /></label>
    <button className="button secondary" disabled={busy || !importFile} onClick={importLegacyCsv}>{busy ? "导入中…" : "匹配旧 doc_id 并导入单元范围"}</button>
    {message && <p className="muted">{message}</p>}
  </div>;
}
