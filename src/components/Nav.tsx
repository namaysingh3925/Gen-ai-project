"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

const links = [
  { href: "/", label: "Generator" },
  { href: "/developers", label: "Developers" },
  { href: "/docs", label: "API Docs" },
];

type Llm = "loading" | "configured" | "missing" | "unknown";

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

function GeminiStatus() {
  const [llm, setLlm] = useState<Llm>("loading");
  useEffect(() => {
    let alive = true;
    fetch("/api/v1/health")
      .then((r) => r.json())
      .then((h: { checks?: { llm?: string } }) => alive && setLlm(h.checks?.llm === "missing" ? "missing" : h.checks?.llm ? "configured" : "unknown"))
      .catch(() => alive && setLlm("unknown"));
    return () => {
      alive = false;
    };
  }, []);

  const text = { loading: "Checking Gemini", configured: "Gemini connected", missing: "Gemini key missing", unknown: "Gemini status unknown" }[llm];
  const color = llm === "configured" ? "var(--added)" : llm === "missing" ? "var(--removed)" : "var(--faint)";
  return (
    <span className="label hidden items-center gap-2 md:inline-flex" role="status">
      <span className="dot" style={{ background: color }} />
      {text}
    </span>
  );
}

export function Nav() {
  const pathname = usePathname();
  return (
    <header className="sticky top-0 z-30 border-b border-rule bg-carbon/85 backdrop-blur-md">
      <div className="shell flex h-16 items-center justify-between gap-4">
        <Link href="/" className="flex items-center gap-2.5" aria-label="RepoScribe home">
          <Mark />
          <span className="heading hidden text-[1.05rem] sm:inline">RepoScribe</span>
        </Link>
        <nav className="flex items-center gap-1 sm:gap-2" aria-label="Main">
          {links.map((l) => {
            const active = l.href === "/" ? pathname === "/" : pathname.startsWith(l.href);
            return (
              <Link
                key={l.href}
                href={l.href}
                aria-current={active ? "page" : undefined}
                className={`relative whitespace-nowrap px-2 py-2 font-mono text-[0.625rem] uppercase tracking-[0.1em] transition-colors sm:px-3 sm:text-[0.6875rem] ${active ? "text-paper" : "text-graphite hover:text-paper"}`}
              >
                {l.label}
                {active && <span aria-hidden className="absolute inset-x-2 -bottom-[13px] h-px bg-highlighter sm:inset-x-3" />}
              </Link>
            );
          })}
        </nav>
        <GeminiStatus />
      </div>
    </header>
  );
}
