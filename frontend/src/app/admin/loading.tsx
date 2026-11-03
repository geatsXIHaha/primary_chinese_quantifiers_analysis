// Shown instantly while an admin page loads its data, so a click never looks unresponsive.
export default function Loading() {
  return <section className="stack" aria-busy="true" aria-label="加载中">
    <div className="skeleton" style={{ height: 34, width: "40%" }} />
    <div className="skeleton" style={{ height: 16, width: "75%" }} />
    <div className="panel stack">{[0, 1, 2, 3, 4, 5].map(i => <div key={i} className="skeleton" style={{ height: 18 }} />)}</div>
  </section>;
}
