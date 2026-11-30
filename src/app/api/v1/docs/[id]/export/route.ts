import { z } from "zod";
import { authenticate } from "@/lib/auth";
import { loadOwnedJob } from "@/lib/generate";
import { preflight, readJson, route } from "@/lib/http";
import { exportReport, readDiagrams, requestedType } from "@/lib/report";
import { DOC_TYPES, REPORT_FORMATS } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 30;
export const OPTIONS = preflight;

const schema = z.object({
  format: z.enum(REPORT_FORMATS),
  type: z.enum(DOC_TYPES).optional(),
  diagrams: z
    .array(z.object({ source: z.string().max(20_000), jpeg: z.base64().max(2_000_000) }))
    .max(8)
    .default([]),
});

/**
 * Export a report with its Mermaid diagrams drawn. Servers have no browser to draw them with, so the
 * caller (the web app) sends each one as a JPEG. GET /api/v1/docs/{id}?format=pdf|docx is the simple
 * version, which prints the diagram source instead.
 */
export const POST = route<{ id: string }>(async (c) => {
  const key = await authenticate(c, "read");
  const body = await readJson(c.req, schema, 4_000_000);
  const job = await loadOwnedJob(c.params.id, key.id);
  return exportReport(job, body.format, { only: requestedType(job, body.type), diagrams: readDiagrams(body.diagrams) });
});
