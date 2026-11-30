import { inflateSync } from "node:zlib";
import { strFromU8, unzipSync } from "fflate";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it } from "vitest";
import { GET } from "@/app/api/v1/docs/[id]/route";
import { POST } from "@/app/api/v1/docs/[id]/export/route";
import { createKey } from "@/lib/auth";
import { createJob, generateInputSchema } from "@/lib/generate";
import { buildOpenApi } from "@/lib/openapi";
import { reportFilename } from "@/lib/report";
import { reportDocx } from "@/lib/report/docx";
import { buildReport, jpegSize, parseBlocks, plain, toChapter, type Inline } from "@/lib/report/model";
import { reportPdf } from "@/lib/report/pdf";
import { kv, resetStoreForTests } from "@/lib/store";
import type { DocJob } from "@/lib/types";

/** Smallest thing that is a JPEG as far as its headers go. */
const jpeg = (w = 40, h = 30) => Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xda, 0, 2, 0xff, 0xd9]);
const MERMAID = 'flowchart TD\n  A["x"] --> B["y"]';

async function finishedJob(docs: Partial<Record<keyof DocJob["documents"], string>>, keyId = "k1", over: Partial<DocJob> = {}) {
  const job = await createJob(generateInputSchema.parse({ repoUrl: "acme/widget" }), keyId, "http://localhost");
  job.status = "completed";
  job.completedAt = "2026-11-30T10:00:00Z";
  for (const [k, markdown] of Object.entries(docs)) job.documents[k as "readme"] = { markdown, model: "m", promptTokens: 1, outputTokens: 1, generatedAt: "", revisions: 0 };
  Object.assign(job, over);
  await kv().set(`job:${job.id}`, job);
  return job;
}

const docxXml = (file: Buffer) => strFromU8(unzipSync(new Uint8Array(file))["word/document.xml"]);
const docxLinks = (file: Buffer) => strFromU8(unzipSync(new Uint8Array(file))["word/_rels/document.xml.rels"]);

/** The PDF's compressed streams, unpacked. */
function pdfStreamList(file: Buffer): string[] {
  const out: string[] = [];
  for (let at = file.indexOf("stream\n"); at >= 0; at = file.indexOf("stream\n", at + 7)) {
    const end = file.indexOf("\nendstream", at);
    if (end < 0) continue;
    try {
      out.push(inflateSync(file.subarray(at + 7, end)).toString("latin1"));
    } catch {
      /* not a compressed stream */
    }
  }
  return out;
}
const pdfStreams = (file: Buffer) => [file.toString("latin1"), ...pdfStreamList(file)].join("\n");
const pages = (file: Buffer) => (file.toString("latin1").match(/\/Type \/Page\b(?!s)/g) ?? []).length;

beforeEach(() => resetStoreForTests());

describe("report content", () => {
  const inlines = (md: string): Inline[] => {
    const [b] = parseBlocks(md);
    return b?.kind === "paragraph" ? b.inlines : [];
  };

  it("keeps formatting", () => {
    expect(inlines("a **b** *c* ~~d~~ `e` [f](https://x.dev)")).toMatchObject([{ text: "a " }, { text: "b", bold: true }, {}, { text: "c", italic: true }, {}, { text: "d", strike: true }, {}, { text: "e", code: true }, {}, { text: "f", link: "https://x.dev" }]);
  });

  it.each(["javascript:alert(1)", "data:text/html,x", "file:///etc/passwd", "./LICENSE", "#top", "vbscript:x"])("never makes %s clickable", (url) => {
    const got = inlines(`[text](${url}) and [ref]\n\n[ref]: ${url}`);
    expect(plain(got)).toBe("text and ref");
    expect(got.some((i) => i.link)).toBe(false);
  });

  it("drops badges, describes other pictures and never fetches them", () => {
    expect(plain(inlines("![License](https://img.shields.io/x) ![Screenshot](https://x.dev/a.png) end"))).toBe("[Image: Screenshot] end");
    expect(parseBlocks("![a](https://img.shields.io/a) ![b](https://img.shields.io/b)")).toEqual([]);
  });

  it("strips HTML but keeps its text, and removes characters XML cannot hold", () => {
    expect(parseBlocks("<!-- note --><div onclick=x>Hi <b>you</b></div>")).toEqual([{ kind: "paragraph", inlines: [{ text: "Hi you" }] }]);
    expect(plain(inlines("a\u0000\u0008b\ud800c￿"))).toBe("a�b�c"); // Markdown itself turns NUL into U+FFFD
    expect(inlines("one<br>two").map((i) => i.text)).toEqual(["one", "\n", "two"]);
  });

  it("evens out ragged tables", () => {
    expect(parseBlocks("| a | b |\n|:-:|--:|\n| 1 |\n| 1 | 2 | 3 |")[0]).toMatchObject({ kind: "table", align: ["center", "right"], rows: [[[{ text: "1" }], []], [[{ text: "1" }], [{ text: "2" }]]] });
  });

  it("gives every chapter exactly one title", () => {
    const c = toChapter("readme", "# One\n\ntext\n\n# Two\n\n## Three");
    expect(c.title).toBe("One");
    expect(c.blocks.flatMap((b) => (b.kind === "heading" ? [b.level] : []))).toEqual([2, 2]);
    expect(toChapter("api", "no heading").title).toBe("API.md");
  });
});

const RICH = `# Widget\n\n> Quote with \`code\`\n\nText **bold** [site](https://example.com/a?b=1&c=2).\n\n## Configuration\n\n- one\n  - two\n- [x] done\n\n3. three\n4. four\n\n| A | B |\n|---|--:|\n| 1 | 2 |\n\n\`\`\`text\n├── src <&> "q"\n\`\`\`\n\n---\n`;
const ARCH = `# Architecture\n\n\`\`\`mermaid\n${MERMAID}\n\`\`\`\n`;

describe("Word report", () => {
  it("uses real Word structures", async () => {
    const job = await finishedJob({ readme: RICH, architecture: ARCH });
    const file = await reportDocx(buildReport(job, undefined, new Map([[MERMAID, { jpeg: jpeg(), width: 40, height: 30 }]])));
    const xml = docxXml(file);
    expect(xml).toContain('<w:pStyle w:val="Heading1"/>');
    expect(xml).toContain('<w:pStyle w:val="Heading2"/>');
    expect(xml.match(/<w:tbl>/g)).toHaveLength(2); // cover + table
    expect(xml).toContain("<w:drawing>");
    expect(xml).toContain("├── src &lt;&amp;&gt;");
    expect(docxLinks(file)).toContain("https://example.com/a?b=1&amp;c=2");
    expect(Object.keys(unzipSync(new Uint8Array(file))).some((p) => /media\/.+\.jpg$/.test(p))).toBe(true);
  });

  it("shows the source of a diagram nobody drew, and leaves the cover out for one document", async () => {
    const job = await finishedJob({ readme: RICH, architecture: ARCH });
    const xml = docxXml(await reportDocx(buildReport(job, "architecture")));
    expect(xml).toContain("flowchart TD");
    expect(xml).not.toContain("DOCUMENTATION REPORT");
    expect(xml).not.toContain("Configuration");
  });
});

describe("PDF report", () => {
  it("has a cover, contents, bookmarks, links and embedded fonts", async () => {
    const job = await finishedJob({ readme: RICH, architecture: ARCH });
    const file = await reportPdf(buildReport(job, undefined, new Map([[MERMAID, { jpeg: jpeg(), width: 40, height: 30 }]])));
    const text = pdfStreams(file);
    expect(file.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pages(file)).toBe(4); // cover, contents, two chapters
    expect(text).toContain("/Outlines");
    expect(text).toContain("https://example.com/a?b=1&c=2");
    expect(text).toContain("/DCTDecode"); // the picture, passed through undecoded
    expect(text).toMatch(/NotoSans/);
  });

  it("records readable text for scripts that are drawn out of order", async () => {
    const file = await reportPdf(buildReport(await finishedJob({ readme: "# क्षेत्र\n\nಸ್ಥಾಪನೆ" }), "readme"));
    expect(pdfStreams(file)).toContain("/ActualText");
  });

  it("splits long code and tables over pages without losing any", async () => {
    const lines = Array.from({ length: 400 }, (_, i) => `line ${i}`).join("\n");
    const rows = Array.from({ length: 200 }, (_, i) => `| ${i} | text |`).join("\n");
    const one = await reportPdf(buildReport(await finishedJob({ readme: `# T\n\n\`\`\`\n${lines}\n\`\`\`\n\n| A | B |\n|---|---|\n${rows}\n` }), "readme"));
    expect(pages(one)).toBeGreaterThan(10);
    expect(pages(one)).toBeLessThan(20);
  });

  /** Where each piece of text starts, page by page: a page's content stream begins by flipping the y axis. */
  const textPositions = (file: Buffer) =>
    pdfStreamList(file)
      .filter((s) => s.startsWith("1 0 0 -1 0 841.89 cm"))
      .map((page) => [...page.matchAll(/1 0 0 1 ([\d.]+) ([\d.]+) Tm/g)].map((m) => [Number(m[1]), Number(m[2])] as const));

  it.each([
    ["two-line items", `- ${"words that wrap onto a second line of the page ".repeat(4)}`],
    ["items that start with code", "- ```\n  a\n  b\n  c\n  d\n  ```"],
    ["items that start with a table", "- | A | B |\n  |---|---|\n  | 1 | 2 |"],
    ["items that start with a quote", `- > ${"quoted words that wrap onto a second line ".repeat(4)}`],
    ["items that start with a list", `- - ${"nested words that wrap onto a second line ".repeat(4)}`],
    ["numbered items", `1. ${"words that wrap onto a second line of the page ".repeat(4)}`],
  ])("keeps the bullet on the page its text is on: %s", async (_, item) => {
    for (let filler = 0; filler < 46; filler += 1) {
      const file = await reportPdf(buildReport(await finishedJob({ readme: `# T\n\n${"line\n\n".repeat(filler)}${item}\n` }), "readme"));
      expect(textPositions(file)).toHaveLength(pages(file)); // so the check below looks at every page
      for (const [n, texts] of textPositions(file).entries()) {
        const body = texts.filter(([, y]) => y > 60); // without the footer
        for (const [x, y] of body.filter(([px]) => px === 60 || px === 76)) {
          const right = body.filter(([px, py]) => px > x + 1 && Math.abs(py - y) < 14);
          expect(right.length, `page ${n + 1}, ${filler} lines above: bullet without text`).toBeGreaterThan(0);
        }
      }
    }
  }, 60_000);

  it.each([
    ["a table row taller than a page", `| A | B |\n|---|---|\n| ${"word ".repeat(4000)} | x |`],
    ["a 5,000-character word", `# T\n\n${"x".repeat(5000)}`],
    ["a table with 30 columns", `|${" h |".repeat(30)}\n|${"---|".repeat(30)}\n|${" some text |".repeat(30)}`],
    ["200 nested quotes", `${"> ".repeat(200)}deep`],
    ["60 nested lists", Array.from({ length: 60 }, (_, i) => `${"  ".repeat(i)}- item`).join("\n")],
    ["empty everything", "# \n\n- \n- [ ]\n\n>\n\n| |\n|-|\n| |\n\n```\n```\n\n[]() ![]()"],
    ["hundreds of headings", Array.from({ length: 300 }, (_, i) => `## Heading ${i}`).join("\n\n")],
    ["a very long heading", `# ${"Long title ".repeat(80)}\n\n## ${"Longer ".repeat(80)}`],
    ["emoji and control characters", "# 🚀 Hi 👩‍👩‍👧\n\n\u0007\u001b[31m text 🇮🇳 ✅"],
    ["an empty document", ""],
  ])("survives %s in both formats", async (_, md) => {
    const report = buildReport(await finishedJob({ readme: md }), undefined);
    const pdf = await reportPdf(report);
    expect(pdf.subarray(-6).toString()).toContain("%%EOF");
    expect(pages(pdf)).toBeLessThan(60);
    expect(docxXml(await reportDocx(report))).not.toMatch(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/);
  }, 30_000);

  it("refuses to print a language it has no letters for, and Word still works", async () => {
    const report = buildReport(await finishedJob({ readme: `# مشروع\n\n${"هذا نص عربي طويل. ".repeat(10)}` }), undefined);
    await expect(reportPdf(report)).rejects.toMatchObject({ status: 422, code: "pdf_script_unsupported" });
    expect(docxXml(await reportDocx(report))).toContain("<w:bidi/>");
  });

  it("a few foreign letters do not block an English report", async () => {
    const pdf = await reportPdf(buildReport(await finishedJob({ readme: `# T\n\n${"English text. ".repeat(60)} مرحبا` }), "readme"));
    expect(pages(pdf)).toBe(1);
  });
});

describe("export endpoints", () => {
  let key: string;
  let keyId: string;
  let job: DocJob;
  beforeEach(async () => {
    const made = await createKey("t", ["read"]);
    key = made.apiKey;
    keyId = made.record.id;
    job = await finishedJob({ readme: RICH, architecture: ARCH }, keyId);
  });
  const ctx = (id = job.id) => ({ params: Promise.resolve({ id }) });
  const get = (query: string, k = key, id?: string) => GET(new NextRequest(`http://localhost/api/v1/docs/${id ?? job.id}?${query}`, { headers: { Authorization: `Bearer ${k}` } }), ctx(id));
  const post = (body: unknown, k = key) => POST(new NextRequest(`http://localhost/api/v1/docs/${job.id}/export`, { method: "POST", headers: { Authorization: `Bearer ${k}` }, body: JSON.stringify(body) }), ctx());

  it.each([
    ["format=pdf", "application/pdf", 'inline; filename="acme-widget-report.pdf"'],
    ["format=pdf&download=1", "application/pdf", 'attachment; filename="acme-widget-report.pdf"'],
    ["format=docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", 'attachment; filename="acme-widget-report.docx"'],
    ["format=docx&type=readme", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", 'attachment; filename="acme-widget-README.docx"'],
    ["format=markdown&type=readme&download=1", "text/markdown; charset=utf-8", 'attachment; filename="README.md"'],
    ["format=markdown&download=1", "text/markdown; charset=utf-8", 'attachment; filename="acme-widget-docs.md"'],
  ])("GET ?%s", async (query, type, disposition) => {
    const res = await get(query);
    expect([res.status, res.headers.get("content-type"), res.headers.get("content-disposition")]).toEqual([200, type, disposition]);
    expect((await res.arrayBuffer()).byteLength).toBeGreaterThan(20);
  });

  it.each<[string, () => Promise<Response>, number, string]>([
    ["an unknown format", () => get("format=exe"), 400, "invalid_format"],
    ["an unknown type", () => get("format=pdf&type=novel"), 400, "invalid_type"],
    ["a document that was not generated", () => get("format=pdf&type=api"), 404, "document_not_found"],
    ["an unknown set", () => get("format=pdf", key, "doc_nope"), 404, "document_not_found"],
    ["POST with an unknown format", () => post({ format: "exe" }), 422, "validation_error"],
    ["a picture that is not a JPEG", () => post({ format: "pdf", diagrams: [{ source: "x", jpeg: Buffer.from("GIF89a....").toString("base64") }] }), 422, "invalid_diagram"],
    ["a picture that is not base64", () => post({ format: "pdf", diagrams: [{ source: "x", jpeg: "!!!" }] }), 422, "validation_error"],
    ["nine pictures", () => post({ format: "pdf", diagrams: Array(9).fill({ source: "x", jpeg: "AAAA" }) }), 422, "validation_error"],
  ])("refuses %s", async (_, act, status, code) => {
    const res = await act();
    expect([res.status, (await res.json()).error.code]).toEqual([status, code]);
  });

  it("is limited to the owner's key and the read scope", async () => {
    const other = (await createKey("o", ["read"])).apiKey;
    const noRead = (await createKey("w", ["webhooks"])).apiKey;
    expect((await get("format=pdf", other)).status).toBe(404);
    expect((await post({ format: "pdf" }, other)).status).toBe(404);
    expect((await post({ format: "pdf" }, noRead)).status).toBe(403);
    expect((await post({ format: "pdf" }, "nope")).status).toBe(401);
  });

  it("409s until the documents are finished", async () => {
    job.status = "running";
    job.updatedAt = new Date().toISOString();
    await kv().set(`job:${job.id}`, job);
    for (const res of [await get("format=pdf"), await get("format=docx"), await get("format=markdown"), await post({ format: "pdf" })]) expect(res.status).toBe(409);
  });

  it("POST puts the drawn diagram into the file, matched by its source", async () => {
    const res = await post({ format: "pdf", type: "architecture", diagrams: [{ source: `${MERMAID.replace("\n", "\r\n")}\n`, jpeg: jpeg().toString("base64") }] });
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-expose-headers")).toContain("Content-Disposition");
    expect(pdfStreams(Buffer.from(await res.arrayBuffer()))).toContain("/DCTDecode");
  });

  it("makes file names that cannot break out of the header", async () => {
    const named = (fullName: string) => reportFilename({ ...job, repo: { ...job.repo, fullName } }, "pdf");
    expect(named('x"\r\nSet-Cookie: a=1')).toMatch(/^[\w.-]+\.pdf$/);
    expect(named("../../etc/passwd")).toBe("etc-passwd-report.pdf");
    expect(named("ಕನ್ನಡ")).toBe("project-report.pdf");
  });

  it("only accepts real JPEG headers of a sane size", () => {
    expect(jpegSize(jpeg(640, 480))).toEqual({ width: 640, height: 480 });
    for (const bad of [Buffer.alloc(0), Buffer.from("\xff\xd8", "latin1"), Buffer.from("PNG"), jpeg(0, 10), jpeg(9000, 10), jpeg().subarray(0, 12)]) expect(jpegSize(bad)).toBeNull();
  });

  it("is documented", () => {
    const paths = buildOpenApi("http://x").paths as Record<string, unknown>;
    expect(paths).toHaveProperty(["/api/v1/generate/upload", "post"]);
    expect(paths).toHaveProperty(["/api/v1/docs/{id}/export", "post"]);
  });
});
