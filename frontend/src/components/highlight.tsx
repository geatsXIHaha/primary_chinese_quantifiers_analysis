// Marks the classifier in a sentence so the reviewer sees the exact spot. With `offset` (this
// candidate's position) only that occurrence is marked — a sentence can repeat the character
// (一笔一画 … 笔画); without it every occurrence is marked.
export default function Highlight({ text, term, offset }: { text: string; term: string; offset?: number | null }) {
  if (!text || !term) return <>{text}</>;
  if (offset != null && text.slice(offset, offset + term.length) === term) {
    return <>{text.slice(0, offset)}<mark className="q">{term}</mark>{text.slice(offset + term.length)}</>;
  }
  const parts = text.split(term);
  return <>{parts.map((part, i) => <span key={i}>{part}{i < parts.length - 1 && <mark className="q">{term}</mark>}</span>)}</>;
}
