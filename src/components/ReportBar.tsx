"use client";

import { useState } from "react";
import { describeError, downloadFile, downloadText, type JobView } from "@/lib/client";
import { drawDiagrams } from "@/lib/diagrams";
import type { DocType, ReportFormat } from "@/lib/types";

type Format = ReportFormat | "markdown";

const FORMATS: { id: Format; label: string; hint: string }[] = [
  { id: "pdf", label: "PDF", hint: "Ready to print or submit" },
  { id: "docx", label: "Word", hint: "Editable .docx" },
  { id: "markdown", label: "Markdown", hint: "For the repository" },
];

/** Download the finished documents as one report, or just the document that is open. */
export function ReportBar({ job, docs, active, fileOf }: { job: JobView; docs: DocType[]; active: DocType; fileOf: (t: DocType) => string }) {
  const [one, setOne] = useState(false);
  const [busy, setBusy] = useState<Format | null>(null);
  const [error, setError] = useState<string | null>(null);
  const single = one && docs.length > 1;
  const stem = job.repo.fullName.replace(/[^\p{L}\p{M}\p{N}._-]+/gu, "-");

  async function download(format: Format) {
    const chosen = single ? [active] : docs;
    const markdown = chosen.map((t) => job.documents[t]!.markdown);
    setError(null);
    if (format === "markdown") {
      return downloadText(chosen.length === 1 ? fileOf(chosen[0]) : `${stem}-docs.md`, markdown.join("\n\n---\n\n"));
    }
    setBusy(format);
    try {
      const diagrams = await drawDiagrams(markdown);
      const body = { format, diagrams, ...(single ? { type: active } : {}) };
      await downloadFile(`/api/v1/docs/${job.id}/export`, { method: "POST", json: body }, `${stem}-report.${format}`);
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="reveal mt-10" aria-labelledby="report-label">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h3 id="report-label" className="label">
          Download report
        </h3>
        {docs.length > 1 && (
          <div className="flex flex-wrap gap-x-5 gap-y-1" role="radiogroup" aria-label="What to include">
            {[false, true].map((v) => (
              <label key={String(v)} className={`label flex cursor-pointer items-center gap-2 ${one === v ? "text-paper" : "hover:text-paper"}`}>
                <input type="radio" name="report-scope" checked={one === v} onChange={() => setOne(v)} className="accent-highlighter" />
                {v ? `Only ${fileOf(active)}` : `All ${docs.length} documents`}
              </label>
            ))}
          </div>
        )}
      </div>
      <div className="cell-grid cell-grid-3">
        {FORMATS.map((f) => (
          <button key={f.id} type="button" onClick={() => void download(f.id)} disabled={busy !== null} aria-busy={busy === f.id} className="report-btn group">
            <span className="min-w-0">
              <span className="heading block text-[1.15rem]">{f.label}</span>
              <span className="mt-1 block text-[0.8rem] text-graphite">{busy === f.id ? "Preparing your file" : f.hint}</span>
            </span>
            <svg aria-hidden width="16" height="16" viewBox="0 0 16 16" fill="none" className={busy === f.id ? "animate-pulse text-highlighter" : "text-graphite transition-colors group-hover:text-highlighter"}>
              <path d="M8 1.5v8.2M4.4 6.4 8 10l3.6-3.6M2 13.8h12" stroke="currentColor" strokeWidth="1.5" />
            </svg>
          </button>
        ))}
        <div className="cell-filler min-[900px]:hidden" aria-hidden />
      </div>
      {error && (
        <p role="alert" className="alert mt-3">
          {error}
        </p>
      )}
    </section>
  );
}
