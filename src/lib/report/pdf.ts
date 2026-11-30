/**
 * Draws a report as a PDF: cover, contents with page numbers, one chapter per document, bookmarks.
 * pdfkit only places glyphs here; line breaking, font fallback and page breaks are done by this file,
 * because its own text flow cannot mix fonts within a line or split tables and code across pages.
 */
import PDFDocument from "pdfkit";
import { ApiError } from "../http";
import { Fonts, type FontStyle } from "./fonts";
import { plain, type Align, type Block, type Inline, type Report } from "./model";

const PAGE = { width: 595.28, height: 841.89, left: 58, right: 58, top: 62, bottom: 66 };
const BODY = PAGE.width - PAGE.left - PAGE.right;
const FLOOR = PAGE.height - PAGE.bottom;

const INK = "#1a1a1e";
const GREY = "#66666e";
const RULE = "#d8d8de";
const WASH = "#f5f5f2";
const LINK = "#1f55b5";
const MARKER = "#ffe04b";

const BODY_SIZE = 10;
const LEADING = 1.5;
const HEADING = { 1: 24, 2: 16, 3: 12.5, 4: 11, 5: 10, 6: 10 } as Record<number, number>;
const MAX_TOC = 120;
const TOC_ROW = 19;

type Doc = InstanceType<typeof PDFDocument>;

interface Piece {
  text: string;
  font: string;
  size: number;
  color: string;
  width: number;
  link?: string;
  strike?: boolean;
  code?: boolean;
}
/** Pieces that must stay on one line, or a space, or a forced break. */
interface Atom {
  pieces: Piece[];
  width: number;
  kind: "word" | "space" | "break";
}
type Line = { pieces: Piece[]; width: number };

interface TextStyle {
  size?: number;
  color?: string;
  bold?: boolean;
  mono?: boolean;
}

/** Joined letters such as "fi" read back as one wrong character, which breaks search and copy. */
const LATIN_FEATURES = { liga: false, clig: false, dlig: false } as unknown as PDFKit.Mixins.OpenTypeFeatures[];
/** Scripts whose letters are reordered and merged when drawn. */
const COMPLEX = /[ऀ-෿]/;
const features = (text: string) => (COMPLEX.test(text) ? undefined : LATIN_FEATURES);

const CJK = /[　-ヿ㐀-鿿豈-﫿＀-￯]/;
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

class Writer {
  doc: Doc;
  fonts: Fonts;
  y = PAGE.top;
  /** x positions of the bars beside open block quotes. */
  private bars: number[] = [];
  /** A bullet or number waiting for its item's first line, so that the two can never land on different pages. */
  private marker: (() => void) | null = null;
  toc: { title: string; level: number; page: number; dest: string }[] = [];
  private outline: { addItem(title: string): unknown } | null = null;

  constructor(private report: Report) {
    this.doc = new PDFDocument({
      size: [PAGE.width, PAGE.height],
      margins: { top: 0, bottom: 0, left: 0, right: 0 }, // page breaks are decided here, never by pdfkit
      bufferPages: true,
      font: Fonts.first() as unknown as string,
      info: { Title: `${report.project}: documentation report`, Author: "MinRead", Subject: "Project documentation", Creator: "MinRead" },
    });
    this.fonts = new Fonts(this.doc);
  }

  /* ---------------------------------- text ---------------------------------- */

  private widths = new Map<string, number>();

  private measure(text: string, font: string, size: number) {
    const key = `${font}|${text}`;
    let unit = this.widths.get(key);
    if (unit === undefined) {
      this.doc.font(font).fontSize(1000);
      unit = this.doc.widthOfString(text, { features: features(text) }) / 1000;
      this.widths.set(key, unit);
    }
    return unit * size;
  }

  private pieces(text: string, style: FontStyle, base: Omit<Piece, "text" | "font" | "width">): Piece[] {
    return this.fonts.runs(text, style).map((r) => ({ ...base, text: r.text, font: r.font, width: this.measure(r.text, r.font, base.size) }));
  }

  private atoms(inlines: Inline[], s: TextStyle): Atom[] {
    const out: Atom[] = [];
    const size = s.size ?? BODY_SIZE;
    for (const i of inlines) {
      const mono = s.mono || i.code;
      const bold = s.bold || i.bold;
      const style: FontStyle = mono ? (bold ? "monoBold" : "mono") : bold ? (i.italic ? "boldItalic" : "bold") : i.italic ? "italic" : "regular";
      const base = { size: i.code ? size * 0.9 : size, color: i.link ? LINK : (s.color ?? INK), link: i.link, strike: i.strike, code: i.code };
      for (const part of i.text.split(/(\n|[^\S\n ]+)/)) {
        if (!part) continue;
        if (part === "\n") out.push({ kind: "break", pieces: [], width: 0 });
        else if (/^[^\S\n ]+$/.test(part)) {
          const pieces = this.pieces(" ", style, base);
          out.push({ kind: "space", pieces, width: sum(pieces) });
        } else {
          // Japanese has no spaces, so a line may break after any character.
          const words = CJK.test(part) ? (part.match(/[　-ヿ㐀-鿿豈-﫿＀-￯][、。，．」』）]*|[^　-ヿ㐀-鿿豈-﫿＀-￯]+/g) ?? [part]) : [part];
          words.forEach((word, n) => {
            const pieces = this.pieces(word, style, base);
            const last = out.at(-1);
            // "**bold**text": no space between, so they wrap as one word.
            if (n === 0 && last?.kind === "word" && !CJK.test(word)) {
              last.pieces.push(...pieces);
              last.width += sum(pieces);
            } else out.push({ kind: "word", pieces, width: sum(pieces) });
          });
        }
      }
    }
    return out;
  }

  /** Cut a word that is wider than the line (long URLs, hashes). */
  private chop(atom: Atom, max: number): Atom[] {
    const out: Atom[] = [];
    let line: Atom = { kind: "word", pieces: [], width: 0 };
    for (const p of atom.pieces) {
      let text = "";
      let width = 0;
      for (const { segment } of graphemes.segment(p.text)) {
        const next = this.measure(text + segment, p.font, p.size);
        if (line.width + next > max && (text || line.pieces.length)) {
          if (text) line.pieces.push({ ...p, text, width });
          out.push({ ...line, width: line.width + width });
          line = { kind: "word", pieces: [], width: 0 };
          text = segment;
          width = this.measure(segment, p.font, p.size);
        } else {
          text += segment;
          width = next;
        }
      }
      if (text) {
        line.pieces.push({ ...p, text, width });
        line.width += width;
      }
    }
    if (line.pieces.length) out.push(line);
    return out;
  }

  layout(inlines: Inline[], width: number, style: TextStyle = {}): Line[] {
    const lines: Line[] = [];
    let line: Line = { pieces: [], width: 0 };
    let gap: Atom | null = null;
    const flush = () => {
      lines.push(line);
      line = { pieces: [], width: 0 };
      gap = null;
    };
    for (const atom of this.atoms(inlines, style)) {
      if (atom.kind === "break") flush();
      else if (atom.kind === "space") gap = line.pieces.length ? atom : null;
      else {
        for (const word of atom.width > width ? this.chop(atom, width) : [atom]) {
          const lead: Atom | null = gap;
          if (line.pieces.length && line.width + (lead?.width ?? 0) + word.width > width + 0.01) flush();
          else if (lead) {
            line.pieces.push(...lead.pieces);
            line.width += lead.width;
          }
          line.pieces.push(...word.pieces);
          line.width += word.width;
          gap = null;
        }
      }
    }
    if (line.pieces.length || !lines.length) lines.push(line);
    return lines;
  }

  /** Draw one laid-out line with its baseline `ascent` below `top`. */
  private drawLine(line: Line, x: number, top: number, size: number, height: number) {
    const baseline = top + (height + size * 0.72) / 2;
    let at = x;
    for (const p of line.pieces) {
      if (p.code) this.doc.rect(at - 0.5, baseline - p.size * 0.95, p.width + 1, p.size * 1.3).fill("#eeeeea");
      at += p.width;
    }
    at = x;
    for (const p of line.pieces) {
      this.doc.font(p.font).fontSize(p.size).fillColor(p.color);
      // Drawn in visual order, so the reading order has to be recorded next to it.
      const complex = COMPLEX.test(p.text);
      if (complex) this.doc.markContent("Span", { actual: p.text });
      this.doc.text(p.text, at, baseline, { lineBreak: false, baseline: "alphabetic", features: features(p.text) });
      if (complex) this.doc.endMarkedContent();
      if (p.strike) this.doc.moveTo(at, baseline - p.size * 0.28).lineTo(at + p.width, baseline - p.size * 0.28).lineWidth(0.6).stroke(p.color);
      if (p.link) this.doc.link(at, baseline - p.size, p.width, p.size * 1.3, p.link);
      at += p.width;
    }
  }

  private paragraph(inlines: Inline[], x: number, width: number, style: TextStyle = {}, leading = LEADING) {
    const size = style.size ?? BODY_SIZE;
    const height = size * leading;
    const lines = this.layout(inlines, width, style);
    // No single first line left at the bottom of a page.
    if (lines.length > 1) this.ensure(height * 2);
    for (const line of lines) {
      this.ensure(height);
      this.ink();
      this.drawLine(line, x, this.y, size, height);
      this.advance(height);
    }
  }

  /* ---------------------------------- pages --------------------------------- */

  newPage() {
    this.doc.addPage();
    this.y = PAGE.top;
  }

  private ensure(height: number) {
    if (this.y + height > FLOOR && this.y > PAGE.top) this.newPage();
  }

  /** Call once it is certain on which page the next thing is drawn, and before drawing it. */
  private ink() {
    const draw = this.marker;
    this.marker = null;
    draw?.();
  }

  private waiting() {
    return this.marker !== null;
  }

  private advance(height: number) {
    for (const x of this.bars) this.doc.rect(x, this.y, 2, Math.min(height, FLOOR - this.y)).fill(MARKER);
    this.y += height;
  }

  /** Vertical space, swallowed at the top of a page. */
  private space(height: number) {
    if (this.y <= PAGE.top) return;
    if (this.y + height > FLOOR) this.y = FLOOR;
    else this.advance(height);
  }

  private pageIndex() {
    const { start, count } = this.doc.bufferedPageRange();
    return start + count - 1;
  }

  private mark(title: string, level: number) {
    const dest = `h${this.toc.length}`;
    this.doc.addNamedDestination(dest, "XYZ", 0, Math.max(0, this.y - 12), null);
    this.toc.push({ title, level, page: this.pageIndex(), dest });
    if (level === 1) this.outline = this.doc.outline.addItem(title);
    else (this.outline ?? this.doc.outline).addItem(title);
  }

  /* ---------------------------------- blocks -------------------------------- */

  private heading(level: number, inlines: Inline[], x: number, width: number) {
    const size = HEADING[level] ?? BODY_SIZE;
    this.space(level === 2 ? 20 : 13);
    const lines = this.layout(inlines, width, { size, bold: true });
    // Keep the heading together with the start of what follows it.
    this.ensure(lines.length * size * 1.28 + 46);
    this.ink();
    if (level === 2) this.mark(plain(inlines), 2);
    for (const line of lines) {
      this.drawLine(line, x, this.y, size, size * 1.28);
      this.advance(size * 1.28);
    }
    if (level === 2) {
      this.advance(4);
      this.doc.moveTo(x, this.y).lineTo(x + width, this.y).lineWidth(0.6).stroke(RULE);
    }
    this.space(level === 2 ? 8 : 4);
  }

  private code(text: string, x: number, width: number, label?: string) {
    const size = 8.4;
    const height = size * 1.45;
    const pad = 9;
    const lines = text.split("\n").flatMap((l) => this.layout([{ text: l.replace(/ /g, " ") || " " }], width - pad * 2, { size, mono: true }));
    if (label) this.paragraph([{ text: label, italic: true }], x, width, { size: 8.5, color: GREY });
    let i = 0;
    while (i < lines.length) {
      this.ensure(pad * 2 + height * Math.min(3, lines.length - i));
      const fit = Math.max(1, Math.min(lines.length - i, Math.floor((FLOOR - this.y - pad * 2) / height)));
      const box = pad * 2 + fit * height;
      this.ink();
      this.doc.rect(x, this.y, width, box).fill(WASH);
      this.doc.rect(x, this.y, 2, box).fill(RULE);
      this.advance(pad);
      for (const line of lines.slice(i, i + fit)) {
        this.drawLine(line, x + pad, this.y, size, height);
        this.advance(height);
      }
      this.advance(pad);
      i += fit;
      if (i < lines.length) this.newPage();
    }
  }

  private diagram(source: string, x: number, width: number) {
    const image = this.report.diagrams.get(source);
    if (!image) return this.code(source, x, width, "Diagram (Mermaid source)");
    const scale = Math.min(width / image.width, 430 / image.height, 0.75);
    const w = image.width * scale;
    const h = image.height * scale;
    this.ensure(h + 8);
    this.ink();
    this.doc.image(image.jpeg, x + (width - w) / 2, this.y, { width: w, height: h });
    this.advance(h);
  }

  private list(block: Extract<Block, { kind: "list" }>, x: number, width: number, depth: number) {
    const last = block.start + block.items.length - 1;
    const indent = block.ordered ? Math.max(18, 8 + String(last).length * 6) : 16;
    block.items.forEach((item, n) => {
      const height = BODY_SIZE * LEADING;
      const outer = this.marker; // set when this list is the first thing inside an item of another one
      this.marker = () => {
        outer?.();
        if (item.checked !== null) {
          const top = this.y + height / 2 - 4;
          this.doc.rect(x + 2, top, 8, 8).lineWidth(0.8).stroke(GREY);
          if (item.checked) this.doc.moveTo(x + 4, top + 4).lineTo(x + 5.6, top + 6).lineTo(x + 8.4, top + 2).lineWidth(1.1).stroke(INK);
        } else {
          const label = block.ordered ? `${block.start + n}.` : depth % 2 ? "–" : "•";
          this.drawLine(this.layout([{ text: label }], 60, { color: GREY })[0], x + 2, this.y, BODY_SIZE, height);
        }
      };
      this.blocks(item.blocks, x + indent, width - indent, depth + 1, 3);
      if (this.waiting()) {
        // The item is empty.
        this.ensure(height);
        this.ink();
        this.advance(height);
      }
      if (n < block.items.length - 1) this.space(2.5);
    });
  }

  private table(block: Extract<Block, { kind: "table" }>, x: number, width: number) {
    const size = 9;
    const height = size * 1.42;
    const pad = 6;
    const columns = block.header.length;
    const all = [block.header, ...block.rows];

    // Each column wants its longest line; a column never gets less than its longest word (within reason).
    const want: number[] = [];
    const least: number[] = [];
    for (let c = 0; c < columns; c++) {
      const atoms = all.map((r, i) => this.atoms(r[c], { size, bold: i === 0 }));
      want[c] = Math.max(20, ...atoms.map((a) => a.reduce((t, w) => t + w.width, 0))) + pad * 2;
      least[c] = Math.min(width / columns, Math.max(20, ...atoms.flat().map((w) => w.width)) + pad * 2);
    }
    const spare = width - least.reduce((a, b) => a + b, 0);
    const extra = want.map((w, c) => Math.max(0, w - least[c]));
    const total = extra.reduce((a, b) => a + b, 0);
    const widths = least.map((w, c) => w + (total > 0 ? (extra[c] / total) * Math.max(0, spare) : Math.max(0, spare) / columns));

    const rowLines = (cells: Inline[][], bold: boolean) => cells.map((cell, c) => this.layout(cell, widths[c] - pad * 2, { size, bold }));
    const head = rowLines(block.header, true);
    const tall = (cells: Line[][]) => Math.max(...cells.map((l) => l.length));

    const drawRow = (cells: Line[][], from: number, count: number, isHead: boolean) => {
      const h = count * height + pad * 1.4;
      const top = this.y;
      this.ink();
      if (isHead) this.doc.rect(x, top, width, h).fill(WASH);
      let left = x;
      cells.forEach((lines, c) => {
        lines.slice(from, from + count).forEach((line, n) => {
          const room = widths[c] - pad * 2 - line.width;
          const shift: Record<Align, number> = { left: 0, center: room / 2, right: room };
          this.drawLine(line, left + pad + Math.max(0, shift[block.align[c]]), top + pad * 0.7 + n * height, size, height);
        });
        left += widths[c];
      });
      this.advance(h);
      this.doc.moveTo(x, this.y).lineTo(x + width, this.y).lineWidth(isHead ? 0.9 : 0.5).stroke(isHead ? GREY : RULE);
    };
    const drawHead = () => drawRow(head, 0, tall(head), true);

    this.ensure((tall(head) + 2) * height + pad * 3);
    drawHead();
    for (const row of block.rows) {
      const cells = rowLines(row, false);
      const lines = tall(cells);
      let from = 0;
      while (from < lines) {
        const room = Math.floor((FLOOR - this.y - pad * 1.4) / height);
        // Rows stay whole unless one is taller than a page.
        const whole = lines - from;
        if (room < Math.min(whole, 30)) {
          this.newPage();
          drawHead();
          continue;
        }
        const count = Math.min(whole, room);
        drawRow(cells, from, count, false);
        from += count;
      }
    }
  }

  blocks(list: Block[], x: number, width: number, depth = 0, gap = 8) {
    list.forEach((b, n) => {
      if (n > 0 && b.kind !== "heading") this.space(gap);
      switch (b.kind) {
        case "heading":
          this.heading(Math.max(2, b.level), b.inlines, x, width);
          break;
        case "paragraph":
          this.paragraph(b.inlines, x, width);
          break;
        case "list":
          this.list(b, x, width, depth);
          break;
        case "code":
          this.code(b.text, x, width);
          break;
        case "diagram":
          this.diagram(b.source, x, width);
          break;
        case "quote":
          this.bars.push(x + 1);
          this.blocks(b.blocks, x + 14, width - 14, depth + 1, 5);
          this.bars.pop();
          break;
        case "table":
          this.table(b, x, width);
          break;
        case "rule":
          this.space(4);
          this.doc.moveTo(x, this.y).lineTo(x + width, this.y).lineWidth(0.6).stroke(RULE);
          this.space(4);
          break;
      }
    });
  }

  /* ----------------------------------- parts --------------------------------- */

  cover() {
    const { report } = this;
    this.doc.rect(0, 0, PAGE.width, 10).fill(MARKER);
    this.y = 190;
    this.paragraph([{ text: "DOCUMENTATION REPORT" }], PAGE.left, BODY, { size: 9, color: GREY, mono: true });
    this.y += 10;
    this.paragraph([{ text: report.project }], PAGE.left, BODY, { size: 34, bold: true }, 1.2);
    if (report.description) {
      this.y += 10;
      this.paragraph([{ text: report.description }], PAGE.left, BODY * 0.85, { size: 12, color: GREY }, 1.45);
    }
    this.y += 34;
    for (const [label, value] of report.facts) {
      this.doc.moveTo(PAGE.left, this.y).lineTo(PAGE.left + BODY, this.y).lineWidth(0.5).stroke(RULE);
      this.y += 5;
      const top = this.y;
      this.paragraph([{ text: label }], PAGE.left, 105, { size: 9.5, color: GREY });
      const link = /^https:\/\/\S+$/.test(value.split(" ")[0]) ? value.split(" ")[0] : undefined;
      this.y = top;
      this.paragraph(link ? [{ text: link, link }, { text: value.slice(link.length) }] : [{ text: value }], PAGE.left + 110, BODY - 110, { size: 9.5 });
      this.y += 5;
    }
    this.doc.moveTo(PAGE.left, this.y).lineTo(PAGE.left + BODY, this.y).lineWidth(0.5).stroke(RULE);
    this.y = PAGE.height - 92;
    this.paragraph([{ text: "Drafted by MinRead with Google Gemini from the project's own files. Review before you publish." }], PAGE.left, BODY, { size: 8.5, color: GREY });
  }

  chapter(c: Report["chapters"][number], newPage: boolean) {
    if (newPage) this.newPage();
    this.paragraph([{ text: c.file }], PAGE.left, BODY, { size: 8.5, color: GREY, mono: true });
    this.y += 2;
    this.mark(c.title, 1);
    const lines = this.layout([{ text: c.title }], BODY, { size: HEADING[1], bold: true });
    for (const line of lines) {
      this.drawLine(line, PAGE.left, this.y, HEADING[1], HEADING[1] * 1.22);
      this.y += HEADING[1] * 1.22;
    }
    this.y += 5;
    this.doc.rect(PAGE.left, this.y, 46, 4).fill(MARKER);
    this.y += 20;
    this.blocks(c.blocks, PAGE.left, BODY);
  }

  /** Filled in last, when the page of every heading is known. */
  contents(firstPage: number, entries: Writer["toc"]) {
    const perPage = Math.floor((FLOOR - PAGE.top - 50) / TOC_ROW);
    entries.forEach((e, n) => {
      if (n % perPage === 0) {
        this.doc.switchToPage(firstPage + n / perPage);
        this.y = PAGE.top;
        if (n === 0) this.drawLine(this.layout([{ text: "Contents" }], BODY, { size: 22, bold: true })[0], PAGE.left, this.y, 22, 28);
        this.y += 50;
      }
      const x = PAGE.left + (e.level === 1 ? 0 : 16);
      const size = e.level === 1 ? 10.5 : 9.5;
      const number = this.layout([{ text: String(e.page + 1) }], 60, { size, color: GREY })[0];
      const room = PAGE.left + BODY - x - 40;
      let title = this.layout([{ text: e.title }], 10_000, { size, bold: e.level === 1 })[0];
      if (title.width > room) {
        const cut = this.layout([{ text: e.title }], room - 12, { size, bold: e.level === 1 })[0];
        title = { ...cut, pieces: [...cut.pieces, ...this.layout([{ text: "…" }], 20, { size })[0].pieces] };
      }
      this.drawLine(title, x, this.y, size, TOC_ROW);
      this.drawLine(number, PAGE.left + BODY - number.width, this.y, size, TOC_ROW);
      this.doc.goTo(x, this.y, BODY, TOC_ROW, e.dest);
      this.y += TOC_ROW;
    });
  }

  footers(skip: number) {
    const { start, count } = this.doc.bufferedPageRange();
    for (let i = start + skip; i < start + count; i++) {
      this.doc.switchToPage(i);
      const y = PAGE.height - 42;
      const left = this.layout([{ text: this.report.project }], BODY - 90, { size: 8, color: GREY })[0];
      const right = this.layout([{ text: `${i + 1} / ${count}` }], 80, { size: 8, color: GREY })[0];
      this.drawLine(left, PAGE.left, y, 8, 12);
      this.drawLine(right, PAGE.left + BODY - right.width, y, 8, 12);
    }
  }
}

/** pdfkit writes an empty entry for a glyph without a character of its own, which shifts every entry after it. */
function repairTextMap(doc: Doc) {
  const fonts = (doc as unknown as { _fontFamilies: Record<string, { unicode?: number[][] }> })._fontFamilies;
  for (const f of Object.values(fonts)) if (f.unicode) f.unicode = Array.from(f.unicode, (cp) => (cp?.length ? cp : [0x200b]));
}

const sum = (pieces: Piece[]) => pieces.reduce((t, p) => t + p.width, 0);

export async function reportPdf(report: Report): Promise<Buffer> {
  const w = new Writer(report);
  const chunks: Buffer[] = [];
  const finished = new Promise<Buffer>((resolve, reject) => {
    w.doc.on("data", (c: Buffer) => chunks.push(c));
    w.doc.on("end", () => resolve(Buffer.concat(chunks)));
    w.doc.on("error", reject);
  });

  let contentsAt = 0;
  if (report.cover) {
    w.cover();
    const entries = report.chapters.reduce((n, c) => n + 1 + c.blocks.filter((b) => b.kind === "heading" && b.level <= 2).length, 0);
    const perPage = Math.floor((FLOOR - PAGE.top - 50) / TOC_ROW);
    contentsAt = 1;
    for (let i = 0; i < Math.ceil(Math.min(entries, MAX_TOC) / perPage); i++) w.newPage();
  }
  report.chapters.forEach((c, n) => w.chapter(c, report.cover || n > 0));
  if (w.fonts.unreadable()) {
    w.doc.end();
    throw new ApiError(422, "pdf_script_unsupported", "The PDF cannot show this language's script yet. Export it as Word (docx) instead, which supports every script.");
  }
  if (report.cover) w.contents(contentsAt, w.toc.slice(0, MAX_TOC));
  w.footers(report.cover ? 1 : 0);
  repairTextMap(w.doc);
  w.doc.end();
  return finished;
}
