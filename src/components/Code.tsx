"use client";

import { useState, type ReactNode } from "react";

type Lang = "sh" | "js";

// Group order: 1 comment, 2 string, 3 keyword/flag, 4 command/number.
const RULES: Record<Lang, RegExp> = {
  sh: /(#[^\n]*)|("[^"\n]*"|'[^'\n]*')|(\B--?[A-Za-z]+\b)|(\bcurl\b)/g,
  js: /(\/\/[^\n]*)|("[^"\n]*"|'[^'\n]*')|(\b(?:import|from|function|return|const|let|if|else|new|await|async|export)\b)|(\b\d+\b)/g,
};
const CLASS = ["", "tok-c", "tok-s", "tok-k", "tok-n"];

function highlight(code: string, lang: Lang): ReactNode[] {
  const out: ReactNode[] = [];
  const re = new RegExp(RULES[lang].source, "g");
  let last = 0;
  for (let m = re.exec(code); m; m = re.exec(code)) {
    if (m.index > last) out.push(code.slice(last, m.index));
    const group = m.slice(1).findIndex((g) => g !== undefined) + 1;
    out.push(
      <span key={m.index} className={CLASS[group]}>
        {m[0]}
      </span>,
    );
    last = m.index + m[0].length;
  }
  if (last < code.length) out.push(code.slice(last));
  return out;
}

export function CopyButton({ text, label = "Copy", className = "btn" }: { text: string; label?: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={className}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1400);
        } catch {
          /* clipboard blocked */
        }
      }}
    >
      {done ? "Copied" : label}
    </button>
  );
}

/** Dark code block with a language bar underneath, like the panels on motion.dev. */
export function Code({ code, lang, label }: { code: string; lang: Lang; label: string }) {
  return (
    <div className="code-panel">
      <pre>
        <code>{highlight(code, lang)}</code>
      </pre>
      <div className="code-bar">
        <span className="label">{label}</span>
        <CopyButton text={code} className="btn btn-ghost" />
      </div>
    </div>
  );
}
