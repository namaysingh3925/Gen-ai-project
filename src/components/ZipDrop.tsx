"use client";

import { useRef, useState, type DragEvent } from "react";
import { prepareZip, ZipError, type PreparedZip } from "@/lib/zip-client";

const size = (bytes: number) => (bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`);
const count = (n: number, noun: string) => `${n.toLocaleString()} ${noun}${n === 1 ? "" : "s"}`;

/** Pick or drop a project ZIP. It is opened and slimmed down here, so what is shown is exactly what gets sent. */
export function ZipDrop({ zip, onChange, disabled }: { zip: PreparedZip | null; onChange: (zip: PreparedZip | null) => void; disabled: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const latest = useRef(0);
  const [over, setOver] = useState(false);
  const [reading, setReading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function take(file: File | undefined) {
    if (!file || disabled) return;
    const turn = ++latest.current;
    setError(null);
    onChange(null);
    setReading(file.name);
    await new Promise((r) => setTimeout(r, 30)); // let "Opening" paint before the work starts
    try {
      const ready = await prepareZip(file);
      if (turn === latest.current) onChange(ready);
    } catch (e) {
      if (turn === latest.current) setError(e instanceof ZipError ? e.message : "This file could not be read.");
    } finally {
      if (turn === latest.current) setReading(null);
      if (input.current) input.current.value = ""; // so the same file can be picked again
    }
  }

  function drop(e: DragEvent) {
    e.preventDefault();
    setOver(false);
    void take(e.dataTransfer.files[0]);
  }

  return (
    <div>
      <label
        className={`zip-drop ${over ? "zip-drop-over" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
      >
        <input ref={input} type="file" accept=".zip,application/zip,application/x-zip-compressed" className="sr-only" disabled={disabled} onChange={(e) => void take(e.target.files?.[0])} aria-describedby="zip-note" />
        {reading ? (
          <span className="label animate-pulse">Opening {reading}</span>
        ) : zip ? (
          <>
            <span className="font-mono text-[0.875rem] text-paper">{zip.name}.zip</span>
            <span className="label">
              {count(zip.kept, "file")} ready <span className="text-faint">/</span> {size(zip.file.size)}
            </span>
            <span className="label text-faint">Click to choose a different ZIP</span>
          </>
        ) : (
          <>
            <span className="text-[0.9375rem] text-paper">Drop your project ZIP here, or click to choose it</span>
            <span className="label text-faint">.zip, up to 400 MB</span>
          </>
        )}
      </label>
      {error && (
        <p role="alert" className="alert mt-3">
          {error}
        </p>
      )}
      <p id="zip-note" role="status" className="mt-3 text-xs leading-relaxed text-graphite">
        {zip && zip.skipped > 0
          ? `Left out ${count(zip.skipped, "file")} that documentation doesn't need (dependencies, build output, media)${zip.secrets ? `, including ${zip.secrets} that may hold passwords or keys` : ""}.`
          : "Dependencies, build output, media and secret files such as .env are removed on your computer before anything is uploaded."}{" "}
        Your files are never stored, only the documents made from them.
      </p>
    </div>
  );
}
