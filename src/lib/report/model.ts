/**
 * The content of a report, independent of file format. Markdown is parsed once into simple blocks that
 * both the PDF and the Word writer draw, so the two files never say different things.
 */
import type { AlignType, Nodes, PhrasingContent, Root, RootContent } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import { DOC_LABELS } from "../prompts";
import { DOC_TYPES, type DocJob, type DocType } from "../types";

export interface Inline {
  text: string;
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  code?: boolean;
  link?: string;
}

export type Align = "left" | "center" | "right";

export type Block =
  | { kind: "heading"; level: number; inlines: Inline[] }
  | { kind: "paragraph"; inlines: Inline[] }
  | { kind: "list"; ordered: boolean; start: number; items: { checked: boolean | null; blocks: Block[] }[] }
  | { kind: "code"; lang: string; text: string }
  | { kind: "diagram"; source: string }
  | { kind: "quote"; blocks: Block[] }
  | { kind: "table"; align: Align[]; header: Inline[][]; rows: Inline[][][] }
  | { kind: "rule" };

export interface Chapter {
  type: DocType;
  file: string;
  title: string;
  blocks: Block[];
}

/** A Mermaid diagram the browser has already drawn (JPEG: neither writer has to decode it). */
export interface Diagram {
  jpeg: Buffer;
  width: number;
  height: number;
}

export interface Report {
  project: string;
  /** Cover page and contents. Off when a single document is exported. */
  cover: boolean;
  description: string | null;
  facts: [string, string][];
  chapters: Chapter[];
  diagrams: Map<string, Diagram>;
}

const MAX_DEPTH = 10;
export const diagramKey = (source: string) => source.replace(/\r\n/g, "\n").trim();

/** Drop what XML cannot hold (Word files are XML) and lone surrogates. */
const clean = (s: string) => s.toWellFormed().replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f￾￿]/g, "");

const safeLink = (url: string | undefined) => (url && /^(https?:\/\/|mailto:)[^\s]+$/i.test(url) && url.length < 2000 ? clean(url) : undefined);

export const plain = (inlines: Inline[]) =>
  inlines
    .map((i) => i.text)
    .join("")
    .replace(/\s+/g, " ")
    .trim();

type Style = Omit<Inline, "text">;
type Links = Map<string, string>;

function inlinesOf(nodes: PhrasingContent[], links: Links, style: Style = {}, depth = 0): Inline[] {
  if (depth > MAX_DEPTH) return [];
  const out: Inline[] = [];
  const add = (text: string, extra: Style = {}) => text && out.push({ ...style, ...extra, text: clean(text) });
  const into = (children: PhrasingContent[], extra: Style) => out.push(...inlinesOf(children, links, { ...style, ...extra }, depth + 1));
  for (const n of nodes) {
    switch (n.type) {
      case "text":
        add(n.value.replace(/\r?\n/g, " "));
        break;
      case "strong":
        into(n.children, { bold: true });
        break;
      case "emphasis":
        into(n.children, { italic: true });
        break;
      case "delete":
        into(n.children, { strike: true });
        break;
      case "inlineCode":
        add(n.value.replace(/\r?\n/g, " "), { code: true });
        break;
      case "link":
        into(n.children, { link: safeLink(n.url) ?? style.link });
        break;
      case "linkReference":
        into(n.children, { link: safeLink(links.get(n.identifier)) ?? style.link });
        break;
      case "break":
        add("\n");
        break;
      case "html":
        if (/^<br\s*\/?>$/i.test(n.value)) add("\n");
        break;
      case "image":
      case "imageReference": {
        // Remote pictures are never fetched. Badges say nothing on paper; other pictures leave their caption.
        const url = n.type === "image" ? n.url : (links.get(n.identifier) ?? "");
        if (n.alt && !/shields\.io|badge/i.test(url)) add(`[Image: ${n.alt}]`, { italic: true });
        break;
      }
      case "footnoteReference":
        add(`[${n.label ?? n.identifier}]`);
        break;
    }
  }
  return out;
}

function blocksOf(nodes: RootContent[], links: Links, depth = 0): Block[] {
  if (depth > MAX_DEPTH) return [];
  const out: Block[] = [];
  for (const n of nodes) {
    switch (n.type) {
      case "heading":
        out.push({ kind: "heading", level: n.depth, inlines: inlinesOf(n.children, links) });
        break;
      case "paragraph": {
        const inlines = inlinesOf(n.children, links);
        if (plain(inlines)) out.push({ kind: "paragraph", inlines });
        break;
      }
      case "list":
        out.push({
          kind: "list",
          ordered: Boolean(n.ordered),
          start: n.start ?? 1,
          items: n.children.map((item) => ({ checked: item.checked ?? null, blocks: blocksOf(item.children, links, depth + 1) })),
        });
        break;
      case "code": {
        const text = clean(n.value.replace(/\r\n/g, "\n").replace(/\t/g, "    "));
        if (n.lang === "mermaid") out.push({ kind: "diagram", source: diagramKey(text) });
        else if (text.trim()) out.push({ kind: "code", lang: n.lang ?? "", text });
        break;
      }
      case "blockquote":
        out.push({ kind: "quote", blocks: blocksOf(n.children, links, depth + 1) });
        break;
      case "table": {
        const rows = n.children.map((r) => r.children.map((c) => inlinesOf(c.children, links)));
        const columns = rows[0].length; // as on GitHub, cells beyond the header are ignored
        const even = rows.map((r) => Array.from({ length: columns }, (_, i) => r[i] ?? []));
        const align = Array.from({ length: columns }, (_, i): Align => ((n.align?.[i] as AlignType) === "center" ? "center" : n.align?.[i] === "right" ? "right" : "left"));
        out.push({ kind: "table", align, header: even[0], rows: even.slice(1) });
        break;
      }
      case "thematicBreak":
        out.push({ kind: "rule" });
        break;
      case "html": {
        const text = clean(n.value.replace(/<!--[\s\S]*?(-->|$)/g, "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim());
        if (text) out.push({ kind: "paragraph", inlines: [{ text }] });
        break;
      }
      case "footnoteDefinition": {
        const blocks = blocksOf(n.children, links, depth + 1);
        const first = blocks[0];
        if (first?.kind === "paragraph") first.inlines.unshift({ text: `[${n.label ?? n.identifier}] ` });
        out.push(...blocks);
        break;
      }
    }
  }
  return out;
}

function collectLinks(node: Nodes, into: Links = new Map()): Links {
  if (node.type === "definition") into.set(node.identifier, node.url);
  else if ("children" in node) for (const c of node.children) collectLinks(c, into);
  return into;
}

export function parseBlocks(markdown: string): Block[] {
  const root: Root = fromMarkdown(markdown, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
  return blocksOf(root.children, collectLinks(root));
}

/** The first H1 becomes the chapter title; any other H1 is demoted so the outline has one title per chapter. */
export function toChapter(type: DocType, markdown: string): Chapter {
  const blocks = parseBlocks(markdown);
  const at = blocks.findIndex((b) => b.kind === "heading" && b.level === 1);
  const h1 = at >= 0 ? blocks[at] : null;
  const heading = h1?.kind === "heading" ? plain(h1.inlines) : "";
  const title = heading.replace(/(\S)\.md$/i, "$1") || DOC_LABELS[type]; // "Architecture.md" is a file, not a title
  const rest = blocks.filter((_, i) => i !== at).map((b) => (b.kind === "heading" && b.level === 1 ? { ...b, level: 2 } : b));
  return { type, file: DOC_LABELS[type], title, blocks: rest };
}

export function buildReport(job: DocJob, only: DocType | undefined, diagrams: Map<string, Diagram> = new Map()): Report {
  const chapters = DOC_TYPES.flatMap((t) => (job.documents[t] && (!only || only === t) ? [toChapter(t, job.documents[t].markdown)] : []));
  const source = job.repo.url ? `${job.repo.url}${job.repo.branch ? ` (branch ${job.repo.branch})` : ""}` : "Uploaded ZIP file";
  const health = job.health?.after ? `${job.health.before?.score ?? 0} before, ${job.health.after.score} after (out of 100)` : null;
  const facts: [string, string | null | undefined][] = [
    ["Source", source],
    ["Generated", new Date(job.completedAt ?? job.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })],
    ["Documents", chapters.map((c) => c.file).join(", ")],
    ["Written in", job.options.language],
    ["Technology", job.analysis?.stack.join(", ")],
    ["Languages", job.analysis?.languages.map((l) => `${l.name} ${l.percent}%`).join(", ")],
    ["License", job.repo.license],
    ["README score", health],
    ["Files read", job.analysis ? `${job.analysis.analyzedFiles.length} of ${job.analysis.fileCount}` : null],
    ["Model", [...new Set(Object.values(job.documents).map((d) => d.model))].join(", ")],
  ];
  return {
    project: clean(job.repo.fullName),
    cover: !only,
    description: job.repo.description ? clean(job.repo.description) : null,
    facts: facts.flatMap(([k, v]) => (v ? [[k, clean(v)] as [string, string]] : [])),
    chapters,
    diagrams,
  };
}

/** Width and height from a JPEG's frame header, or null when the data is not a usable JPEG. */
export function jpegSize(data: Buffer): { width: number; height: number } | null {
  if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8) return null;
  let at = 2;
  while (at + 9 < data.length) {
    if (data[at] !== 0xff) return null;
    const marker = data[at + 1];
    if (marker >= 0xc0 && marker <= 0xc3) {
      const size = { height: data.readUInt16BE(at + 5), width: data.readUInt16BE(at + 7) };
      return size.width > 0 && size.height > 0 && size.width <= 8000 && size.height <= 8000 ? size : null;
    }
    at += 2 + data.readUInt16BE(at + 2);
  }
  return null;
}
