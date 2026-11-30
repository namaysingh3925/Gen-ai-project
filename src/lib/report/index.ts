/** Turns a finished document set into a downloadable report. */
import { ApiError } from "../http";
import { DOC_LABELS } from "../prompts";
import { DOC_TYPES, type DocJob, type DocType, type ReportFormat } from "../types";
import { reportDocx } from "./docx";
import { buildReport, diagramKey, jpegSize, type Diagram } from "./model";
import { reportPdf } from "./pdf";

const MIME: Record<ReportFormat, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

/** The document a `type` parameter asks for, or undefined for "all of them". */
export function requestedType(job: DocJob, type: string | null | undefined): DocType | undefined {
  if (!type) return undefined;
  if (!(DOC_TYPES as readonly string[]).includes(type)) throw new ApiError(400, "invalid_type", `type must be one of: ${DOC_TYPES.join(", ")}.`);
  if (!job.documents[type as DocType]) throw new ApiError(404, "document_not_found", `This document set has no "${type}" document.`);
  return type as DocType;
}

export function assertExportable(job: DocJob) {
  if (job.status !== "completed") throw new ApiError(409, "not_ready", `The document set is ${job.status}; it can be exported once it is completed.`);
}

/** Header-safe file name: `acme-widget-report.pdf`, or `acme-widget-README.pdf` for one document. */
export function reportFilename(job: DocJob, format: string, only?: DocType) {
  const project = job.repo.fullName.normalize("NFKD").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[-.]+|[-.]+$/g, "").slice(0, 80) || "project";
  return `${project}-${only ? DOC_LABELS[only].replace(/\.md$/, "") : "report"}.${format}`;
}

/** Validate browser-drawn diagrams. Anything that is not a plain JPEG is refused, never decoded. */
export function readDiagrams(list: { source: string; jpeg: string }[]): Map<string, Diagram> {
  const out = new Map<string, Diagram>();
  for (const d of list) {
    const jpeg = Buffer.from(d.jpeg, "base64");
    const size = jpegSize(jpeg);
    if (!size) throw new ApiError(422, "invalid_diagram", "Diagrams must be base64-encoded JPEG images.");
    out.set(diagramKey(d.source), { jpeg, ...size });
  }
  return out;
}

export async function exportReport(job: DocJob, format: ReportFormat, opts: { only?: DocType; diagrams?: Map<string, Diagram>; inline?: boolean } = {}): Promise<Response> {
  assertExportable(job);
  const report = buildReport(job, opts.only, opts.diagrams);
  const file = format === "pdf" ? await reportPdf(report) : await reportDocx(report);
  return new Response(new Uint8Array(file), {
    status: 200,
    headers: {
      "Content-Type": MIME[format],
      "Content-Length": String(file.length),
      "Content-Disposition": `${opts.inline ? "inline" : "attachment"}; filename="${reportFilename(job, format, opts.only)}"`,
    },
  });
}
