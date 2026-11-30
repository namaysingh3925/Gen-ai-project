/**
 * Deterministic "README health" rubric (no LLM involved). Scores 0-100 and tells the author
 * exactly what is missing. We score the existing README ("before") and the generated one ("after").
 * The rubric is the same in every language: a translated README scores what its English twin would.
 */
import { isEnglish, looksLike, mentions, normalise, stripLinks, type Term } from "./health-terms";
import type { Health, HealthCheck } from "./types";

const has = (text: string, re: RegExp) => re.test(text);

const HEADING_TERMS: Term[] = ["install", "usage", "features", "stack", "structure"];

/** Finds a section by its English name or, in other languages, by its translated name. */
function reader(md: string, headingText: string) {
  if (isEnglish(md)) return (text: "headings" | "body", re: RegExp, _term: Term) => has(text === "headings" ? headingText : md, re);
  const h = normalise(headingText);
  const body = normalise(md);
  const english: Partial<Record<Term, RegExp>> = { install: INSTALL, usage: USAGE, features: FEATURES, stack: STACK, structure: STRUCTURE };
  // With fewer than two familiar headings the language is unknown to us: go by what the sections contain.
  const unreadable = HEADING_TERMS.filter((t) => english[t]!.test(headingText) || mentions(h, t)).length < 2;
  return (text: "headings" | "body", re: RegExp, term: Term) =>
    has(text === "headings" ? headingText : md, re) || mentions(text === "headings" ? h : body, term) || (unreadable && looksLike(md, term));
}

const INSTALL = /install|getting started|setup|set up|quick ?start/i;
const USAGE = /usage|example|how to use|demo/i;
const FEATURES = /feature|overview|about|highlights|why/i;
const STACK = /tech|built with|stack|requirement|prerequisite|dependenc/i;
const STRUCTURE = /structure|architecture|api|endpoint|layout|folder/i;

/** Japanese, Chinese and Korean say in one character what takes several letters elsewhere. */
const textLength = (s: string) => s.length + (s.match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g)?.length ?? 0);

function headings(md: string): string {
  return (md.match(/^#{1,6}\s+.+$/gm) ?? []).join("\n");
}

export function scoreReadme(markdown: string | null | undefined): Health {
  const md = (markdown ?? "").trim();
  const finds = reader(md, headings(md));
  const codeBlocks = (md.match(/```/g) ?? []).length / 2;
  const prose = stripLinks(md.replace(/```[\s\S]*?```/g, "").replace(/^#.*$/gm, "")).trim();

  const checks: HealthCheck[] = [
    { id: "exists", label: "README exists", weight: 8, passed: md.length > 0, hint: "Add a README.md at the repository root." },
    { id: "title", label: "Has a title (H1)", weight: 5, passed: has(md, /^#\s+\S/m), hint: "Start with a single `# Project Name` heading." },
    { id: "description", label: "Explains what the project does", weight: 10, passed: textLength(prose) >= 120, hint: "Add a short paragraph describing the purpose and who it is for." },
    { id: "install", label: "Installation / getting started", weight: 15, passed: finds("headings", INSTALL, "install"), hint: "Add an Installation or Getting Started section with exact commands." },
    { id: "usage", label: "Usage with examples", weight: 15, passed: finds("headings", USAGE, "usage") && codeBlocks >= 1, hint: "Show a runnable usage example in a code block." },
    { id: "code", label: "Code blocks for commands", weight: 5, passed: codeBlocks >= 2, hint: "Put shell commands and snippets in fenced code blocks." },
    { id: "features", label: "Features / overview", weight: 5, passed: finds("headings", FEATURES, "features"), hint: "List the key features." },
    { id: "stack", label: "Tech stack or requirements", weight: 5, passed: finds("headings", STACK, "stack"), hint: "State prerequisites and the main technologies." },
    { id: "config", label: "Configuration / environment", weight: 5, passed: finds("body", /\.env|environment variable|configuration|config\b/i, "config"), hint: "Document configuration and environment variables." },
    { id: "badges", label: "Status badges", weight: 5, passed: has(md, /img\.shields\.io|badge/i), hint: "Add build, license or version badges." },
    { id: "license", label: "License mentioned", weight: 5, passed: finds("body", /licen[sc]e/i, "license"), hint: "State the license." },
    { id: "contributing", label: "Contribution guidance", weight: 5, passed: finds("body", /contribut/i, "contributing"), hint: "Explain how others can contribute." },
    { id: "structure", label: "Structure / API / architecture", weight: 5, passed: finds("headings", STRUCTURE, "structure"), hint: "Describe the project layout or public API." },
    { id: "length", label: "Sufficient detail", weight: 7, passed: textLength(md) >= 800, hint: "A README under ~800 characters is rarely enough." },
  ];

  const score = checks.reduce((s, c) => s + (c.passed ? c.weight : 0), 0);
  const grade = score >= 90 ? "A" : score >= 75 ? "B" : score >= 55 ? "C" : score >= 35 ? "D" : "F";
  return { score, grade, checks };
}
