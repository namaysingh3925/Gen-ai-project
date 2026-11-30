import { authenticate } from "@/lib/auth";
import { deleteJob, loadOwnedJob, serializeJob } from "@/lib/generate";
import { ApiError, json, noContent, preflight, route } from "@/lib/http";
import { DOC_LABELS } from "@/lib/prompts";
import { assertExportable, exportReport, reportFilename, requestedType } from "@/lib/report";
import { REPORT_FORMATS, type DocType, type ReportFormat } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 30;
export const OPTIONS = preflight;

/**
 * Fetch a document set.
 *   ?format=json (default) | markdown | pdf | docx   -  export as JSON, raw Markdown, or a PDF / Word report
 *   ?type=readme|architecture|api|contributing|changelog   -  a single document (every format but json)
 *   ?download=1   -  add a Content-Disposition attachment header (Word files always have it)
 */
export const GET = route<{ id: string }>(async (c) => {
  const key = await authenticate(c, "read");
  const job = await loadOwnedJob(c.params.id, key.id);
  const q = new URL(c.req.url).searchParams;
  const format = q.get("format") ?? "json";

  if (format === "json") return json(serializeJob(job));
  const isReport = (REPORT_FORMATS as readonly string[]).includes(format);
  if (format !== "markdown" && !isReport) throw new ApiError(400, "invalid_format", `format must be one of: json, markdown, ${REPORT_FORMATS.join(", ")}.`);
  assertExportable(job);
  const only = requestedType(job, q.get("type"));
  const download = q.get("download") === "1" || q.get("download") === "true";
  if (isReport) return exportReport(job, format as ReportFormat, { only, inline: format === "pdf" && !download });

  const body = only ? job.documents[only]!.markdown : (Object.entries(job.documents) as [DocType, { markdown: string }][]).map(([, d]) => d.markdown).join("\n\n---\n\n");
  const filename = only ? DOC_LABELS[only] : reportFilename(job, "md").replace(/-report\.md$/, "-docs.md");
  const headers: Record<string, string> = { "Content-Type": "text/markdown; charset=utf-8" };
  if (download) headers["Content-Disposition"] = `attachment; filename="${filename}"`;
  return new Response(body, { status: 200, headers });
});

export const DELETE = route<{ id: string }>(async (c) => {
  const key = await authenticate(c, "generate");
  const job = await loadOwnedJob(c.params.id, key.id);
  await deleteJob(job);
  return noContent();
});
