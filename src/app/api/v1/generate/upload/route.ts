import { after } from "next/server";
import { authenticate } from "@/lib/auth";
import { createUploadJob, runJob, serializeJob, uploadInputSchema } from "@/lib/generate";
import { ApiError, json, preflight, readForm, route, validate } from "@/lib/http";
import { assertQuotaAvailable } from "@/lib/ratelimit";
import { dispatchJobEvent } from "@/lib/webhooks";
import { openProjectZip } from "@/lib/zip";
import { MAX_ZIP_BYTES } from "@/lib/zip-rules";

export const runtime = "nodejs";
export const maxDuration = 60;
export const OPTIONS = preflight;

/** Background work (generation + webhook delivery) must finish before maxDuration; keep a margin. */
const FUNCTION_BUDGET_MS = 57_000;

/**
 * Generate documentation for a project uploaded as a ZIP (multipart/form-data).
 *   file      the ZIP, at most 4 MB
 *   types     readme,architecture,... (comma separated or repeated)
 *   style, language, name, async    optional, as for POST /api/v1/generate
 * The archive is read in memory and discarded: only the generated documents are stored.
 */
export const POST = route(async (c) => {
  const deadline = Date.now() + FUNCTION_BUDGET_MS;
  const key = await authenticate(c, "generate");
  const form = await readForm(c.req, MAX_ZIP_BYTES + 100_000);

  const text = (name: string) => {
    const v = form.get(name);
    return typeof v === "string" && v.trim() ? v : undefined;
  };
  const types = form.getAll("types").flatMap((v) => (typeof v === "string" ? v.split(",") : [])).map((t) => t.trim()).filter(Boolean);
  const input = validate(uploadInputSchema, {
    types: types.length ? types : undefined,
    style: text("style"),
    language: text("language"),
    name: text("name"),
    async: /^(1|true)$/i.test(text("async") ?? ""),
  });
  const file = form.get("file");
  if (!(file instanceof File)) throw new ApiError(422, "missing_file", 'Attach the project ZIP as the form field "file".');

  const project = openProjectZip(new Uint8Array(await file.arrayBuffer()), { name: input.name, filename: file.name });
  await assertQuotaAvailable(key.id);

  const job = await createUploadJob(input, project, key.id, c.origin);
  const location = `${c.origin}/api/v1/docs/${job.id}`;

  if (input.async) {
    after(async () => {
      const done = await runJob(job, undefined, project);
      await dispatchJobEvent(done, deadline);
    });
    return json(serializeJob(job), 202, { Location: location });
  }

  const done = await runJob(job, undefined, project);
  after(() => dispatchJobEvent(done, deadline));
  if (done.status === "failed" && done.error) {
    throw new ApiError(
      done.error.status ?? 500,
      done.error.code,
      done.error.message,
      { docId: done.id },
      done.error.retryAfter ? { "Retry-After": done.error.retryAfter } : {},
    );
  }
  return json(serializeJob(done), 201, { Location: location });
});
