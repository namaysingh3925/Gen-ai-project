/**
 * Fonts for the PDF report. PDF has no font fallback of its own, so text is cut into runs and each run
 * gets the first font that really contains its characters: Latin, Hindi and Marathi, Kannada, Japanese,
 * then DejaVu for Greek, Cyrillic, arrows and symbols. Files are only read when a character needs them.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import type PDFDocument from "pdfkit";

type Doc = InstanceType<typeof PDFDocument>;

interface Face {
  file: string;
  /** Scripts this file is for. Without one it is tried for every character. */
  range?: RegExp;
}

const DEVANAGARI = /[ऀ-ॿ᳐-᳿꣠-ꣿ‌‍]/;
const KANNADA = /[ಀ-೿‌‍]/;
const CJK = /[　-ヿㇰ-ㇿ㐀-鿿豈-﫿＀-￯]/;

const shared = (weight: 400 | 700): Face[] => [
  { file: `noto-sans-devanagari-devanagari-${weight}-normal.woff`, range: DEVANAGARI },
  { file: `noto-sans-kannada-kannada-${weight}-normal.woff`, range: KANNADA },
  { file: `noto-sans-jp-japanese-${weight}-normal.woff`, range: CJK },
];
const latin = (weight: 400 | 700, style: "normal" | "italic"): Face[] => [
  { file: `noto-sans-latin-${weight}-${style}.woff` },
  { file: `noto-sans-latin-ext-${weight}-${style}.woff` },
];

const CHAINS = {
  regular: [...latin(400, "normal"), ...shared(400), { file: "DejaVuSans.ttf" }],
  bold: [...latin(700, "normal"), ...shared(700), { file: "DejaVuSans-Bold.ttf" }],
  italic: [...latin(400, "italic"), ...shared(400), { file: "DejaVuSans.ttf" }],
  boldItalic: [...latin(700, "italic"), ...shared(700), { file: "DejaVuSans-Bold.ttf" }],
  mono: [{ file: "DejaVuSansMono.ttf" }, ...shared(400), { file: "DejaVuSans.ttf" }],
  monoBold: [{ file: "DejaVuSansMono-Bold.ttf" }, ...shared(700), { file: "DejaVuSans-Bold.ttf" }],
} satisfies Record<string, Face[]>;

export type FontStyle = keyof typeof CHAINS;

/** Scripts written right to left, which the PDF writer cannot lay out (DejaVu has the letters, but not the order). */
const RTL = /[֐-ࣿיִ-﷿ﹰ-﻿]/;
/** Characters that belong to whatever comes before them, whichever font that is in. */
const JOINS = /[\s\p{M}\p{P}‌‍]/u;
const LETTER = /\p{L}/u;

const dataCache = new Map<string, Buffer>();
const coverageCache = new Map<string, Set<number>>();

/**
 * Unpack a WOFF into the plain TrueType file inside it. fontkit can read WOFF directly, but it inflates a
 * whole table again for every glyph it looks up: 16 ms per character with the Japanese font.
 */
function unpackWoff(woff: Buffer): Buffer {
  const count = woff.readUInt16BE(12);
  const header = Buffer.alloc(12 + count * 16);
  const power = Math.floor(Math.log2(count));
  woff.copy(header, 0, 4, 8); // sfnt flavour
  header.writeUInt16BE(count, 4);
  header.writeUInt16BE(16 << power, 6);
  header.writeUInt16BE(power, 8);
  header.writeUInt16BE(count * 16 - (16 << power), 10);
  const parts: Uint8Array[] = [header];
  let offset = header.length;
  for (let i = 0; i < count; i++) {
    const at = 44 + i * 20;
    const start = woff.readUInt32BE(at + 4);
    const packed = woff.readUInt32BE(at + 8);
    const size = woff.readUInt32BE(at + 12);
    const raw = woff.subarray(start, start + packed);
    const table = packed < size ? inflateSync(raw) : raw;
    const entry = 12 + i * 16;
    woff.copy(header, entry, at, at + 4); // tag
    woff.copy(header, entry + 4, at + 16, at + 20); // checksum
    header.writeUInt32BE(offset, entry + 8);
    header.writeUInt32BE(size, entry + 12);
    const padding = (4 - (size % 4)) % 4;
    parts.push(table, Buffer.alloc(padding));
    offset += size + padding;
  }
  return Buffer.concat(parts);
}

function fontData(file: string): Buffer {
  let data = dataCache.get(file);
  if (!data) {
    // Shipped with the server code by outputFileTracingIncludes in next.config.ts.
    data = readFileSync(join(/* turbopackIgnore: true */ process.cwd(), "assets", "fonts", file));
    if (file.endsWith(".woff")) data = unpackWoff(data);
    dataCache.set(file, data);
  }
  return data;
}

export interface Run {
  text: string;
  font: string;
}

export class Fonts {
  letters = 0;
  missing = 0;
  private registered = new Set<string>();
  private runCache = new Map<string, { runs: Run[]; letters: number; missing: number }>();

  constructor(private doc: Doc) {}

  static first = () => fontData("noto-sans-latin-400-normal.woff");

  private covers(file: string, cp: number): boolean {
    if (!this.registered.has(file)) {
      this.doc.registerFont(file, fontData(file));
      this.registered.add(file);
    }
    let set = coverageCache.get(file);
    if (!set) {
      this.doc.font(file);
      set = new Set((this.doc as unknown as { _font: { font: { characterSet: number[] } } })._font.font.characterSet);
      coverageCache.set(file, set);
    }
    return set.has(cp);
  }

  private pick(chain: Face[], char: string, cp: number): string | null {
    if (RTL.test(char)) return null;
    for (const face of chain) if ((!face.range || face.range.test(char)) && this.covers(face.file, cp)) return face.file;
    return null;
  }

  /** Split text into runs that can each be drawn with one font. Characters no font has are left out. */
  runs(text: string, style: FontStyle): Run[] {
    const key = `${style}:${text}`;
    const known = this.runCache.get(key);
    if (known) {
      this.letters += known.letters;
      this.missing += known.missing;
      return known.runs;
    }
    const before = { letters: this.letters, missing: this.missing };
    const chain: Face[] = CHAINS[style];
    const out: Run[] = [];
    for (const char of text) {
      const cp = char.codePointAt(0)!;
      const last = out.at(-1);
      const letter = LETTER.test(char);
      if (letter) this.letters++;
      const font = last && JOINS.test(char) && this.covers(last.font, cp) ? last.font : this.pick(chain, char, cp);
      if (!font) {
        if (letter) {
          this.missing++;
          const mark = this.pick(chain, "?", 63)!;
          if (last?.font === mark) last.text += "?";
          else out.push({ text: "?", font: mark });
        }
        continue; // emoji and symbols: dropped, they are decoration
      }
      if (last?.font === font) last.text += char;
      else out.push({ text: char, font });
    }
    if (text.length < 60) this.runCache.set(key, { runs: out, letters: this.letters - before.letters, missing: this.missing - before.missing });
    return out;
  }

  /** True when so much text has no glyphs that the file would be unreadable. */
  unreadable() {
    return this.missing > 20 && this.missing / this.letters > 0.02;
  }
}
