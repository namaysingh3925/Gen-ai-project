/**
 * Writes a report as a Word document, using Word's own heading styles, lists, tables and links so that
 * it can be edited, restyled and navigated like any other document.
 */
import {
  AlignmentType,
  Bookmark,
  BorderStyle,
  Document,
  ExternalHyperlink,
  Footer,
  HeadingLevel,
  ImageRun,
  InternalHyperlink,
  LevelFormat,
  LineRuleType,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TabStopType,
  TextRun,
  WidthType,
  type ILevelsOptions,
  type IParagraphOptions,
  type ParagraphChild,
} from "docx";
import { plain, type Block, type Inline, type Report } from "./model";

const INK = "1A1A1E";
const GREY = "66666E";
const RULE = "D8D8DE";
const WASH = "F5F5F2";
const LINK = "1F55B5";
const MARKER = "FFE04B";

// Word picks the second and third font itself for Indian and East Asian scripts.
const TEXT = { ascii: "Calibri", hAnsi: "Calibri", cs: "Nirmala UI", eastAsia: "Yu Gothic" };
const MONO = { ascii: "Consolas", hAnsi: "Consolas", cs: "Nirmala UI", eastAsia: "Yu Gothic" };

const PAGE_WIDTH = 11906;
const MARGIN = 1134; // 2 cm
const BODY = PAGE_WIDTH - MARGIN * 2;
const HEADINGS = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6];
const RTL = /[֐-ࣿיִ-﷿ﹰ-﻿]/;
const NONE = { style: BorderStyle.NONE, size: 0, color: "auto" };

interface Place {
  indent: number;
  quote: boolean;
  level: number;
}

class DocxWriter {
  private lists: { reference: string; levels: ILevelsOptions[] }[] = [];
  private headings = 0;
  toc: { title: string; level: number; anchor: string }[] = [];

  constructor(private report: Report) {}

  private runs(inlines: Inline[], base: { bold?: boolean; size?: number; color?: string; mono?: boolean } = {}): ParagraphChild[] {
    const run = (i: Inline, text: string, newline: boolean) =>
      new TextRun({
        text,
        break: newline ? 1 : undefined,
        bold: i.bold || base.bold,
        italics: i.italic,
        strike: i.strike,
        font: i.code || base.mono ? MONO : TEXT,
        size: i.code ? Math.round((base.size ?? 21) * 0.92) : base.size,
        color: i.link ? LINK : base.color,
        underline: i.link ? {} : undefined,
        shading: i.code ? { type: ShadingType.CLEAR, fill: "EEEEEA", color: "auto" } : undefined,
        rightToLeft: RTL.test(text) || undefined,
      });
    return inlines.flatMap((i): ParagraphChild[] => {
      const parts = i.text.split("\n").map((t, n) => run(i, t, n > 0));
      return i.link ? [new ExternalHyperlink({ link: i.link, children: parts })] : parts;
    });
  }

  private paragraph(inlines: Inline[], place: Place, options: IParagraphOptions = {}) {
    return new Paragraph({
      spacing: { after: 110, line: 288, lineRule: LineRuleType.AUTO },
      indent: place.indent ? { left: place.indent } : undefined,
      border: place.quote ? { left: { style: BorderStyle.SINGLE, size: 18, color: MARKER, space: 10 } } : undefined,
      bidirectional: RTL.test(plain(inlines)) || undefined,
      children: this.runs(inlines),
      ...options,
    });
  }

  heading(level: number, inlines: Inline[], place: Place): Paragraph {
    const title = plain(inlines);
    const anchor = `h${this.headings++}`;
    if (level <= 2 && title) this.toc.push({ title, level, anchor });
    return new Paragraph({
      heading: HEADINGS[Math.min(6, level) - 1],
      indent: place.indent ? { left: place.indent } : undefined,
      bidirectional: RTL.test(title) || undefined,
      children: [new Bookmark({ id: anchor, children: [new TextRun({ text: title, font: TEXT, rightToLeft: RTL.test(title) || undefined })] })],
    });
  }

  private code(text: string, place: Place) {
    return new Paragraph({
      style: "Code",
      indent: { left: place.indent + 120, right: 120 },
      children: text.split("\n").map((line, n) => new TextRun({ text: line, break: n ? 1 : undefined, font: MONO, size: 17 })),
    });
  }

  private diagram(source: string, place: Place): Paragraph[] {
    const image = this.report.diagrams.get(source);
    if (!image) return [this.paragraph([{ text: "Diagram (Mermaid source)", italic: true }], place, { keepNext: true }), this.code(source, place)];
    const scale = Math.min(620 / image.width, 560 / image.height, 1);
    return [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 120, after: 160 },
        children: [
          new ImageRun({
            type: "jpg",
            data: image.jpeg,
            transformation: { width: Math.round(image.width * scale), height: Math.round(image.height * scale) },
            altText: { name: "Diagram", title: "Diagram", description: source.slice(0, 400) },
          }),
        ],
      }),
    ];
  }

  private list(block: Extract<Block, { kind: "list" }>, place: Place): (Paragraph | Table)[] {
    const reference = `list${this.lists.length}`;
    const left = place.indent + 360;
    this.lists.push({
      reference,
      levels: [
        {
          level: 0,
          start: block.start,
          format: block.ordered ? LevelFormat.DECIMAL : LevelFormat.BULLET,
          text: block.ordered ? "%1." : place.level % 2 ? "–" : "•",
          alignment: AlignmentType.LEFT,
          style: { paragraph: { indent: { left, hanging: 300 } }, run: { color: GREY } },
        },
      ],
    });
    return block.items.flatMap((item) => {
      const [first, ...rest] = item.blocks;
      const inner = { ...place, indent: left, level: place.level + 1 };
      const lead: Inline[] = item.checked === null ? [] : [{ text: item.checked ? "☑ " : "☐ " }];
      const text = first?.kind === "paragraph" ? first.inlines : [];
      const line = new Paragraph({
        numbering: item.checked === null ? { reference, level: 0 } : undefined,
        indent: item.checked === null ? undefined : { left, hanging: 300 },
        spacing: { after: 50, line: 276, lineRule: LineRuleType.AUTO },
        bidirectional: RTL.test(plain(text)) || undefined,
        children: this.runs([...lead, ...text]),
      });
      return [line, ...this.blocks(first?.kind === "paragraph" ? rest : item.blocks, inner)];
    });
  }

  private table(block: Extract<Block, { kind: "table" }>, place: Place): (Paragraph | Table)[] {
    const width = BODY - place.indent;
    const columns = block.header.length;
    // Explicit widths: Word, Google Docs and LibreOffice then all agree on the layout.
    const weight = block.header.map((h, c) => Math.min(60, Math.max(6, ...[h, ...block.rows.map((r) => r[c])].map((cell) => plain(cell).length))));
    const total = weight.reduce((a, b) => a + b, 0);
    const least = Math.min(1100, width / columns);
    const raw = weight.map((w) => Math.max(least, (w / total) * width));
    const scale = width / raw.reduce((a, b) => a + b, 0);
    const widths = raw.map((w) => Math.floor(w * scale));

    const row = (cells: Inline[][], head: boolean) =>
      new TableRow({
        tableHeader: head,
        cantSplit: true,
        children: cells.map(
          (cell, c) =>
            new TableCell({
              width: { size: widths[c], type: WidthType.DXA },
              margins: { top: 60, bottom: 60, left: 100, right: 100 },
              shading: head ? { type: ShadingType.CLEAR, fill: WASH, color: "auto" } : undefined,
              children: [
                new Paragraph({
                  alignment: { left: AlignmentType.LEFT, center: AlignmentType.CENTER, right: AlignmentType.RIGHT }[block.align[c]],
                  bidirectional: RTL.test(plain(cell)) || undefined,
                  children: this.runs(cell, { bold: head, size: 19 }),
                }),
              ],
            }),
        ),
      });
    const line = { style: BorderStyle.SINGLE, size: 4, color: RULE };
    return [
      new Table({
        width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA },
        indent: place.indent ? { size: place.indent, type: WidthType.DXA } : undefined,
        columnWidths: widths,
        layout: TableLayoutType.FIXED,
        borders: { top: line, bottom: line, left: NONE, right: NONE, insideHorizontal: line, insideVertical: NONE },
        rows: [row(block.header, true), ...block.rows.map((r) => row(r, false))],
      }),
      new Paragraph({ spacing: { after: 80 }, children: [] }),
    ];
  }

  blocks(list: Block[], place: Place): (Paragraph | Table)[] {
    return list.flatMap((b): (Paragraph | Table)[] => {
      switch (b.kind) {
        case "heading":
          return [this.heading(Math.max(2, b.level), b.inlines, place)];
        case "paragraph":
          return [this.paragraph(b.inlines, place)];
        case "list":
          return this.list(b, place);
        case "code":
          return [this.code(b.text, place)];
        case "diagram":
          return this.diagram(b.source, place);
        case "quote":
          return this.blocks(b.blocks, { ...place, indent: place.indent + 280, quote: true });
        case "table":
          return this.table(b, place);
        case "rule":
          return [new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: RULE, space: 1 } }, spacing: { after: 160 }, children: [] })];
      }
    });
  }

  private cover(): (Paragraph | Table)[] {
    const { report } = this;
    const line = { style: BorderStyle.SINGLE, size: 4, color: RULE };
    const cell = (inlines: Inline[], width: number, color?: string) =>
      new TableCell({
        width: { size: width, type: WidthType.DXA },
        margins: { top: 70, bottom: 70, left: 0, right: 100 },
        children: [new Paragraph({ children: this.runs(inlines, { size: 20, color }) })],
      });
    const value = (v: string): Inline[] => {
      const url = v.split(" ")[0];
      return /^https:\/\//.test(url) ? [{ text: url, link: url }, { text: v.slice(url.length) }] : [{ text: v }];
    };
    return [
      new Paragraph({ spacing: { before: 2600, after: 120 }, children: this.runs([{ text: "DOCUMENTATION REPORT" }], { size: 18, color: GREY, mono: true }) }),
      new Paragraph({
        spacing: { after: 160 },
        border: { bottom: { style: BorderStyle.SINGLE, size: 36, color: MARKER, space: 10 } },
        children: this.runs([{ text: report.project }], { size: 64, bold: true }),
      }),
      ...(report.description ? [new Paragraph({ spacing: { before: 160, after: 120 }, children: this.runs([{ text: report.description }], { size: 24, color: GREY }) })] : []),
      new Paragraph({ spacing: { after: 320 }, children: [] }),
      new Table({
        width: { size: BODY, type: WidthType.DXA },
        columnWidths: [2100, BODY - 2100],
        layout: TableLayoutType.FIXED,
        borders: { top: line, bottom: line, left: NONE, right: NONE, insideHorizontal: line, insideVertical: NONE },
        rows: report.facts.map(([k, v]) => new TableRow({ children: [cell([{ text: k }], 2100, GREY), cell(value(v), BODY - 2100)] })),
      }),
      new Paragraph({
        spacing: { before: 500 },
        children: this.runs([{ text: "Drafted by MinRead with Google Gemini from the project's own files. Review before you publish." }], { size: 17, color: GREY }),
      }),
    ];
  }

  private contents(): Paragraph[] {
    return [
      new Paragraph({ pageBreakBefore: true, spacing: { after: 200 }, children: this.runs([{ text: "Contents" }], { size: 44, bold: true }) }),
      ...this.toc.slice(0, 120).map(
        (e) =>
          new Paragraph({
            spacing: { after: 50 },
            indent: e.level === 1 ? undefined : { left: 320 },
            children: [new InternalHyperlink({ anchor: e.anchor, children: [new TextRun({ text: e.title, bold: e.level === 1, font: TEXT, color: INK })] })],
          }),
      ),
    ];
  }

  build(): Document {
    const { report } = this;
    const start: Place = { indent: 0, quote: false, level: 0 };
    // Chapters first: writing them collects the headings the contents page lists.
    const chapters = report.chapters.flatMap((c, n) => [
      new Paragraph({ pageBreakBefore: report.cover || n > 0, keepNext: true, spacing: { after: 40 }, children: this.runs([{ text: c.file }], { size: 17, color: GREY, mono: true }) }),
      this.heading(1, [{ text: c.title }], start),
      ...this.blocks(c.blocks, start),
    ]);
    const front = report.cover ? [...this.cover(), ...this.contents()] : [];
    const heading = (size: number, before: number, after: number) => ({
      run: { size, bold: true, color: INK, font: TEXT },
      paragraph: { spacing: { before, after }, keepNext: true, keepLines: true },
    });

    return new Document({
      creator: "MinRead",
      title: `${report.project}: documentation report`,
      description: "Project documentation",
      numbering: { config: this.lists },
      styles: {
        default: {
          document: { run: { font: TEXT, size: 21, color: INK } },
          heading1: heading(48, 0, 220),
          heading2: { ...heading(32, 380, 130), paragraph: { ...heading(32, 380, 130).paragraph, border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: RULE, space: 4 } } } },
          heading3: heading(26, 260, 90),
          heading4: heading(23, 220, 70),
          heading5: heading(21, 200, 60),
          heading6: heading(21, 200, 60),
        },
        paragraphStyles: [
          {
            id: "Code",
            name: "Code",
            basedOn: "Normal",
            run: { font: MONO, size: 17 },
            paragraph: {
              spacing: { before: 60, after: 180, line: 252, lineRule: LineRuleType.AUTO },
              border: { left: { style: BorderStyle.SINGLE, size: 12, color: RULE, space: 8 } },
            },
            quickFormat: true,
          },
        ],
      },
      sections: [
        {
          properties: { titlePage: report.cover, page: { size: { width: PAGE_WIDTH, height: 16838 }, margin: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN } } },
          footers: {
            first: new Footer({ children: [new Paragraph({ children: [] })] }),
            default: new Footer({
              children: [
                new Paragraph({
                  tabStops: [{ type: TabStopType.RIGHT, position: BODY }],
                  children: [
                    new TextRun({ text: report.project, size: 16, color: GREY, font: TEXT }),
                    new TextRun({ children: ["\t", PageNumber.CURRENT, " / ", PageNumber.TOTAL_PAGES], size: 16, color: GREY, font: TEXT }),
                  ],
                }),
              ],
            }),
          },
          children: [...front, ...chapters],
        },
      ],
    });
  }
}

export const reportDocx = (report: Report): Promise<Buffer> => Packer.toBuffer(new DocxWriter(report).build());
