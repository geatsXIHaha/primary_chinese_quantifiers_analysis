// Review-queue navigation shared by the review page (上一条/下一条 links) and the
// "确认审核并下一条" action. Order: same document by PDF page, then any other document.
type Row = { id: string; document_id: string; pdf_page: number };

export async function neighbourInQueue(supabase: any, row: Row, direction: "next" | "prev"): Promise<string | null> {
  const forward = direction === "next";
  const op = forward ? "gt" : "lt";
  const { data } = await supabase.from("occurrence_review_queue").select("id")
    .eq("document_id", row.document_id)
    .or(`pdf_page.${op}.${row.pdf_page},and(pdf_page.eq.${row.pdf_page},id.${op}.${row.id})`)
    .order("pdf_page", { ascending: forward }).order("id", { ascending: forward }).limit(1);
  if (data?.[0]) return data[0].id;
  if (!forward) return null;
  const { data: other } = await supabase.from("occurrence_review_queue").select("id")
    .neq("id", row.id).neq("document_id", row.document_id).order("grade").order("pdf_page").limit(1);
  return other?.[0]?.id ?? null;
}

// Rule-based suggestions for the "specific part": the numeral/demonstrative before the
// classifier and 1–3 characters after it. Shown as clickable chips; never saved automatically.
const QUANTITY = "一二三四五六七八九十百千万两几半每这那哪某整满好多";
const STOP = /[\s，。！？、；：“”‘’（）《》…⋯,.!?;:()"']/;

export function phraseSuggestions(context: string, classifier: string, offset?: number | null) {
  const at = offset != null && context.slice(offset, offset + classifier.length) === classifier ? offset : context.indexOf(classifier);
  if (at < 0) return { phrases: [] as string[], headwords: [] as string[] };
  let start = at;
  while (start > 0 && at - start < 4 && QUANTITY.includes(context[start - 1])) start--;
  const before = context.slice(start, at);
  let after = "";
  for (const ch of context.slice(at + classifier.length)) { if (STOP.test(ch) || after.length >= 3) break; after += ch; }
  const headwords = [1, 2, 3].filter(n => n <= after.length).map(n => after.slice(0, n));
  const phrases = before ? headwords.map(h => `${before}${classifier}${h}`) : [];
  return { phrases, headwords };
}
