"use client";
import { useState } from "react";
import { NA, TBD, SEMANTIC_COLORS, TAXONOMY, level2Options, level3Options } from "@/lib/taxonomy";

// Linked dropdowns for the three classification levels: each level only offers the
// options that belong under the level above, so reviews always stay inside the system.
export default function ClassificationFields({ level1, level2, level3, colors, ai }: {
  level1: string; level2: string; level3: string; colors: string[];
  ai?: { level1: string; level2: string; level3: string; colors: string[] };
}) {
  const [l1, setL1] = useState(level1);
  const [l2, setL2] = useState(level2);
  const [l3, setL3] = useState(level3);
  const subs = level2Options(l1);
  const thirds = level3Options(l1, l2);
  const noLevel2 = l1 in TAXONOMY && subs.length === 0;
  const noLevel3 = noLevel2 || (l2 in (TAXONOMY[l1] || {}) && thirds.length === 0);
  function pick1(value: string) {
    setL1(value);
    const next = level2Options(value);
    if (!next.includes(l2)) { setL2(value in TAXONOMY && !next.length ? NA : ""); setL3(value in TAXONOMY && !next.length ? NA : ""); }
  }
  function pick2(value: string) {
    setL2(value);
    const next = level3Options(l1, value);
    if (!next.includes(l3)) setL3(value in (TAXONOMY[l1] || {}) && !next.length ? NA : "");
  }
  const aiText = ai && [ai.level1, ai.level2, ai.level3].some(Boolean) ? [ai.level1, ai.level2, ai.level3].filter(Boolean).join(" ／ ") : "";
  return <div className="stack" style={{ gap: 10 }}>
    <div className="spread"><b>量词分类</b>{aiText && <span className="muted">AI 建议：{aiText}{ai?.colors.length ? `｜${ai.colors.join("、")}` : ""}
      {" "}<button type="button" className="chip" onClick={() => { setL1(ai!.level1); setL2(ai!.level2); setL3(ai!.level3); }}>采用 AI 分类 ↵</button></span>}</div>
    <div className="form-grid" style={{ gridTemplateColumns: "repeat(3,minmax(0,1fr))" }}>
      <label>一层<select className="input" name="quantifier_level1_final" value={l1} onChange={e => pick1(e.target.value)}>
        <option value="">— 未填 —</option>{Object.keys(TAXONOMY).map(o => <option key={o}>{o}</option>)}<option>{TBD}</option><option>{NA}</option></select></label>
      <label>二层<select className="input" name="quantifier_level2_final" value={l2} onChange={e => pick2(e.target.value)} disabled={noLevel2}>
        {noLevel2 ? <option value={NA}>{NA}</option> : <><option value="">— 未填 —</option>{subs.map(o => <option key={o}>{o}</option>)}<option>{TBD}</option>{!(l1 in TAXONOMY) && <option>{NA}</option>}</>}</select>
        {noLevel2 && <input type="hidden" name="quantifier_level2_final" value={NA} />}</label>
      <label>三层<select className="input" name="quantifier_level3_final" value={l3} onChange={e => setL3(e.target.value)} disabled={noLevel3}>
        {noLevel3 ? <option value={NA}>{NA}</option> : <><option value="">— 未填 —</option>{thirds.map(o => <option key={o}>{o}</option>)}<option>{TBD}</option>{!(l2 in (TAXONOMY[l1] || {})) && <option>{NA}</option>}</>}</select>
        {noLevel3 && <input type="hidden" name="quantifier_level3_final" value={NA} />}</label>
    </div>
    <div><b>语义特色</b>
      <div className="choices" style={{ marginTop: 6 }}>{SEMANTIC_COLORS.map(c => <label key={c}>
        <input type="checkbox" name="semantic_color_final" value={c} defaultChecked={colors.includes(c)} /><span>{c}</span></label>)}</div></div>
  </div>;
}
