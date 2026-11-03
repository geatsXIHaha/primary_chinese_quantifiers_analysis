"use client";
import { useState } from "react";
import { createClient } from "@/lib/supabase/browser";

type Row = { grade: string; unit_name: string; classifier: string };

// Small RFC4180-compatible parser so Chinese labels and quoted commas are preserved.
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
    else if (ch === "\n") { row.push(cell.trim()); if (row.some(x => x)) rows.push(row); row = []; cell = ""; }
    else if (ch !== "\r") cell += ch;
  }
  row.push(cell.trim()); if (row.some(x => x)) rows.push(row);
  return rows;
}

const normHeader = (value: string) => value.trim().toLowerCase().replace(/[\s_（）()]/g, "");
export default function CurriculumImport() {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function importFile() {
    if (!file) { setMessage("请先选择 CSV 文件。"); return; }
    setBusy(true); setMessage("正在读取并导入…");
    try {
      const rows = parseCsv(await file.text());
      if (rows.length < 2) throw new Error("CSV 没有数据行。");
      const headers = rows[0].map(normHeader);
      const getIndex = (names: string[]) => headers.findIndex(h => names.includes(h));
      const gradeIndex = getIndex(["年级", "年纪", "grade"]);
      const unitIndex = getIndex(["单元", "unit", "unitname"]);
      const quantifierIndex = getIndex(["量词", "classifier", "quantifier"]);
      if ([gradeIndex, unitIndex, quantifierIndex].some(x => x < 0))
        throw new Error("CSV 必须包含三列：年级、单元、量词。也可使用 grade、unit、classifier。");
      const parsed: Row[] = rows.slice(1).map(r => ({
        grade: (r[gradeIndex] || "").trim(), unit_name: (r[unitIndex] || "").trim(), classifier: (r[quantifierIndex] || "").trim()
      })).filter(r => r.grade && r.unit_name && r.classifier);
      if (!parsed.length) throw new Error("没有找到有效的年级、单元、量词组合。");
      const invalid = parsed.filter(r => !/^[一二三四五六七八九十]+年级$/.test(r.grade));
      if (invalid.length) throw new Error(`发现不标准的年级写法：${invalid.slice(0, 3).map(x => x.grade).join("、")}。请使用“一年级”至“六年级”。`);
      const supabase = createClient();
      let mappingCount = 0;
      const errors: string[] = [];
      for (const r of parsed) {
        const { data: q, error: qError } = await supabase.from("curriculum_quantifiers")
          .upsert({ classifier: r.classifier, is_active: true }, { onConflict: "classifier" })
          .select("id").single();
        if (qError || !q) { errors.push(`${r.classifier}: ${qError?.message || "量词保存失败"}`); continue; }
        const { error: pointError } = await supabase.from("curriculum_points").upsert({
          quantifier_id: q.id, grade: r.grade, unit_name: r.unit_name, source_file: file.name
        }, { onConflict: "quantifier_id,grade,unit_name" });
        if (pointError) errors.push(`${r.grade} ${r.unit_name} ${r.classifier}: ${pointError.message}`);
        else mappingCount++;
      }
      const uniqueTerms = new Set(parsed.map(r => r.classifier));
      setMessage(`导入完成：${uniqueTerms.size} 个不同量词，${mappingCount} 条年级—单元对应关系。${errors.length ? `另有 ${errors.length} 条失败：${errors.slice(0, 3).join("；")}` : "没有导入错误。"}`);
    } catch (e: any) { setMessage(`导入失败：${e?.message || e}`); }
    finally { setBusy(false); }
  }
  return <div className="panel stack">
    <h2>导入重点语法量词清单</h2>
    <p className="muted">CSV 三列：年级、单元、量词。一词在多个年级／单元出现时分别占多行；系统会自动合并为一词一行的“教材必教语法量词”表。</p>
    <input className="input" type="file" accept=".csv,text/csv" onChange={e => setFile(e.target.files?.[0] || null)} />
    <button className="button" disabled={busy} onClick={importFile}>{busy ? "导入中…" : "上传并导入 CSV"}</button>
    {message && <p className="muted">{message}</p>}
  </div>;
}
