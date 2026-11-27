"use client";

import { useEffect, useId, useState } from "react";

/** Renders a Mermaid diagram client-side; falls back to the source if the LLM's syntax is invalid. */
export function Mermaid({ chart }: { chart: string }) {
  const id = `mmd${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const [svg, setSvg] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setSvg(null);
    setFailed(false);
    (async () => {
      try {
        const mermaid = (await import("mermaid")).default;
        const css = getComputedStyle(document.documentElement);
        const font = css.getPropertyValue("--font-mona").trim() || "ui-sans-serif, sans-serif";
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          theme: "base",
          themeVariables: {
            darkMode: true,
            fontFamily: font,
            background: "#09090b",
            primaryColor: "#19191c",
            primaryTextColor: "#edece8",
            primaryBorderColor: "#3a3a41",
            secondaryColor: "#111113",
            tertiaryColor: "#111113",
            lineColor: "#8d8d94",
            textColor: "#c4c3be",
            clusterBkg: "#111113",
            clusterBorder: "#26262b",
            edgeLabelBackground: "#111113",
          },
        });
        const valid = await mermaid.parse(chart, { suppressErrors: true });
        if (!valid) throw new Error("invalid diagram");
        const out = await mermaid.render(id, chart);
        if (!cancelled) setSvg(out.svg);
      } catch {
        document.getElementById(`d${id}`)?.remove();
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [chart, id]);

  if (failed) {
    return (
      <figure className="not-prose my-4">
        <pre className="overflow-x-auto border border-rule bg-panel p-3 font-mono text-xs text-paper-dim">{chart}</pre>
        <figcaption className="label mt-2">Diagram source. It could not be rendered; paste it into mermaid.live to fix it.</figcaption>
      </figure>
    );
  }
  if (!svg) {
    return <div className="not-prose label my-4 animate-pulse border border-rule bg-panel p-6 text-center">Rendering diagram</div>;
  }
  return (
    <div
      className="not-prose hatch my-6 overflow-x-auto border border-rule bg-panel p-5 [&_svg]:mx-auto [&_svg]:h-auto [&_svg]:max-w-full"
      role="img"
      aria-label="Architecture diagram"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
