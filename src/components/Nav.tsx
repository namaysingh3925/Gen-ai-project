"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AccountMenu } from "./AccountMenu";
import { Mark } from "./Mark";

const links = [
  { href: "/", label: "Generator" },
  { href: "/developers", label: "Developers" },
  { href: "/docs", label: "API Docs" },
];

export function Nav() {
  const pathname = usePathname();
  return (
    <header className="sticky top-0 z-30 border-b border-rule bg-carbon/85 backdrop-blur-md">
      <div className="shell flex h-16 items-center justify-between gap-1 max-[359px]:px-3 sm:gap-4">
        <Link href="/" className="flex items-center gap-2.5" aria-label="MinRead home">
          <Mark />
          <span className="heading hidden text-[1.05rem] sm:inline">MinRead</span>
        </Link>
        <nav className="flex items-center sm:gap-2" aria-label="Main">
          {links.map((l) => {
            const active = l.href === "/" ? pathname === "/" : pathname.startsWith(l.href);
            return (
              <Link
                key={l.href}
                href={l.href}
                aria-current={active ? "page" : undefined}
                className={`relative whitespace-nowrap px-1 py-2 font-mono text-[0.5625rem] uppercase tracking-[0.04em] transition-colors max-[359px]:px-0.5 min-[400px]:px-1.5 sm:px-3 sm:text-[0.6875rem] sm:tracking-[0.1em] ${active ? "text-paper" : "text-graphite hover:text-paper"}`}
              >
                {l.label}
                {active && <span aria-hidden className="absolute inset-x-1 -bottom-[13px] h-px bg-highlighter sm:inset-x-3" />}
              </Link>
            );
          })}
        </nav>
        <AccountMenu />
      </div>
    </header>
  );
}
