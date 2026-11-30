/** `{#}`: code braces around a markdown heading - the whole product in three characters. */
export function Mark() {
  return (
    <span aria-hidden className="font-mono text-[0.95rem] font-bold tracking-tight" style={{ fontVariationSettings: '"wdth" 100' }}>
      <span className="text-graphite">{"{"}</span>
      <span className="text-highlighter">#</span>
      <span className="text-graphite">{"}"}</span>
    </span>
  );
}
