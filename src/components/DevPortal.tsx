"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { api, describeError, getStoredKey, issueKey, setStoredKey } from "@/lib/client";
import { DOC_TYPES, WEBHOOK_EVENTS } from "@/lib/types";
import { Code, CopyButton } from "./Code";

interface KeyInfo {
  id: string;
  name: string;
  scopes: string[];
  keyPreview: string;
  createdAt: string;
  lastUsedAt: string | null;
  limits: { requestsPerMinute: number; generationsPerDay: number };
  usage: { generationsToday: number; generationsRemainingToday: number; quotaResetsAt: string };
}
interface Hook {
  id: string;
  url: string;
  events: string[];
  description: string | null;
  active: boolean;
  failureCount: number;
  createdAt: string;
}
interface Delivery {
  id: string;
  event: string;
  status: "success" | "failed";
  attempts: number;
  responseStatus: number | null;
  error: string | null;
  durationMs: number;
  at: string;
}
interface SyncItem {
  id: string;
  repo: string;
  options: { types: string[] };
  payloadUrl: string;
  triggerCount: number;
  lastTriggeredAt: string | null;
}

function Section({ eyebrow, title, subtitle, children }: { eyebrow: string; title: string; subtitle?: string; children: ReactNode }) {
  return (
    <section className="grid gap-8 border-t border-rule py-14 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-12">
      <div>
        <p className="label">{eyebrow}</p>
        <h2 className="heading mt-3 text-[1.65rem]">{title}</h2>
        {subtitle && <p className="mt-3 text-sm leading-relaxed text-graphite">{subtitle}</p>}
      </div>
      <div className="min-w-0 space-y-6">{children}</div>
    </section>
  );
}

function ErrorLine({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="alert">
      <span className="label mr-3 text-removed">Error</span>
      {children}
    </p>
  );
}

function Check() {
  return (
    <span className="check" aria-hidden>
      <svg width="9" height="9" viewBox="0 0 10 10">
        <path d="M1.5 5.2 4 7.6 8.6 2.4" fill="none" stroke="currentColor" strokeWidth="1.8" />
      </svg>
    </span>
  );
}

function SecretBox({ title, items }: { title: string; items: { label: string; value: string }[] }) {
  return (
    <div role="status" className="notice space-y-3">
      <p className="label text-highlighter">{title}: shown once, copy it now</p>
      {items.map((i) => (
        <div key={i.label} className="flex flex-wrap items-center gap-3">
          <span className="label w-24 shrink-0">{i.label}</span>
          <code className="min-w-0 flex-1 break-all border border-rule bg-carbon px-2.5 py-2 font-mono text-xs text-paper">{i.value}</code>
          <CopyButton text={i.value} />
        </div>
      ))}
    </div>
  );
}

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : "never");

/* ----------------------------------- API key ----------------------------------- */

function KeySection({ origin }: { origin: string }) {
  const [info, setInfo] = useState<KeyInfo | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const [reveal, setReveal] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setInfo(await api<KeyInfo>("/api/v1/keys/me"));
      setKey(getStoredKey());
      setError(null);
    } catch (e) {
      setError(describeError(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function rotate() {
    if (!window.confirm("Rotate this key? The current secret stops working immediately.")) return;
    setBusy(true);
    try {
      const res = await api<{ apiKey: string }>("/api/v1/keys/me/rotate", { method: "POST" });
      setStoredKey(res.apiKey);
      setReveal(true);
      await load();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  async function revoke() {
    if (!window.confirm("Revoke this key and create a new one? Anything using the old key will get 401.")) return;
    setBusy(true);
    try {
      await api("/api/v1/keys/me", { method: "DELETE" });
      setStoredKey(null);
      await issueKey();
      setReveal(true);
      await load();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  const shown = key ? (reveal ? key : (info?.keyPreview ?? "rsk_************")) : "No key stored in this browser";
  const keyForDocs = reveal && key ? key : "$MINREAD_API_KEY";
  const used = info?.usage.generationsToday ?? 0;
  const limit = info?.limits.generationsPerDay ?? 1;

  return (
    <Section eyebrow="Authentication" title="Your API key" subtitle="This browser created its own key automatically. Use the same key from scripts and other apps.">
      {error && <ErrorLine>{error}</ErrorLine>}
      <div className="flex flex-wrap items-stretch gap-2">
        <code className="field field-mono flex min-w-0 flex-1 items-center break-all">{shown}</code>
        {key && (
          <>
            <button className="btn" onClick={() => setReveal(!reveal)}>
              {reveal ? "Hide" : "Reveal"}
            </button>
            <CopyButton text={key} />
          </>
        )}
      </div>

      {info && (
        <div className="cell-grid sm:grid-cols-3">
          <div className="bg-carbon p-4">
            <div className="label mb-3">Scopes</div>
            <div className="flex flex-wrap gap-1.5">
              {info.scopes.map((s) => (
                <span key={s} className="tag">
                  {s}
                </span>
              ))}
            </div>
          </div>
          <div className="bg-carbon p-4">
            <div className="label mb-2">Rate limit</div>
            <div className="heading text-3xl tabular-nums">{info.limits.requestsPerMinute}</div>
            <div className="label mt-1 text-faint">requests / minute</div>
          </div>
          <div className="bg-carbon p-4">
            <div className="label mb-2">Generations today</div>
            <div className="heading text-3xl tabular-nums">
              {used}
              <span className="text-graphite"> / {limit}</span>
            </div>
            <div className="mt-3 h-1 bg-raised">
              <div className="h-full bg-highlighter" style={{ width: `${Math.min(100, (used / limit) * 100)}%` }} />
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button className="btn" onClick={rotate} disabled={busy}>
          Rotate secret
        </button>
        <button className="btn" onClick={revoke} disabled={busy}>
          Revoke &amp; create new
        </button>
        <span className="label ml-1 text-faint">
          Created {fmt(info?.createdAt ?? null)} &middot; last used {fmt(info?.lastUsedAt ?? null)}
        </span>
      </div>

      <div className="space-y-3 pt-2">
        <h3 className="label">Quickstart</h3>
        <Code
          lang="sh"
          label="curl"
          code={`# 1. generate (sync; use "async": true to get a 202 and poll instead)
curl -X POST ${origin}/api/v1/generate \\
  -H "Authorization: Bearer ${keyForDocs}" \\
  -H "Content-Type: application/json" \\
  -d '{"repoUrl":"https://github.com/octocat/Hello-World","types":["readme"]}'

# or upload a project ZIP (max 4 MB)
curl -X POST ${origin}/api/v1/generate/upload \\
  -H "Authorization: Bearer ${keyForDocs}" \\
  -F "file=@project.zip" -F "types=readme,architecture"

# 2. export the result: format=pdf, docx, markdown or json
curl -H "Authorization: Bearer ${keyForDocs}" \\
  "${origin}/api/v1/docs/<id>?format=pdf&download=1" -o report.pdf`}
        />
      </div>
    </Section>
  );
}

/* ------------------------------------ webhooks ------------------------------------ */

function WebhooksSection() {
  const [hooks, setHooks] = useState<Hook[]>([]);
  const [url, setUrl] = useState("");
  const [events, setEvents] = useState<string[]>(["doc.completed", "doc.failed"]);
  const [secret, setSecret] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [testResult, setTestResult] = useState<Record<string, Delivery>>({});
  const [logs, setLogs] = useState<Record<string, Delivery[] | null>>({});

  const load = useCallback(async () => {
    try {
      setHooks((await api<{ data: Hook[] }>("/api/v1/webhooks")).data);
    } catch (e) {
      setError(describeError(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function create(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSecret(null);
    try {
      const res = await api<Hook & { secret: string }>("/api/v1/webhooks", { method: "POST", json: { url: url.trim(), events } });
      setSecret(res.secret);
      setUrl("");
      await load();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  async function test(id: string) {
    setError(null);
    try {
      const d = await api<Delivery>(`/api/v1/webhooks/${id}/test`, { method: "POST" });
      setTestResult((r) => ({ ...r, [id]: d }));
      await load();
    } catch (err) {
      setError(describeError(err));
    }
  }

  async function toggleLog(id: string) {
    if (logs[id]) return setLogs((l) => ({ ...l, [id]: null }));
    try {
      setLogs((l) => ({ ...l, [id]: [] }));
      const res = await api<{ data: Delivery[] }>(`/api/v1/webhooks/${id}/deliveries`);
      setLogs((l) => ({ ...l, [id]: res.data }));
    } catch (err) {
      setError(describeError(err));
    }
  }

  async function remove(id: string) {
    if (!window.confirm("Delete this webhook?")) return;
    try {
      await api(`/api/v1/webhooks/${id}`, { method: "DELETE" });
      await load();
    } catch (err) {
      setError(describeError(err));
    }
  }

  const toggleEvent = (ev: string) => setEvents((cur) => (cur.includes(ev) ? cur.filter((x) => x !== ev) : [...cur, ev]));

  return (
    <Section eyebrow="Events" title="Webhooks" subtitle="Get a signed JSON POST when a document set finishes. HTTPS endpoints only; private and localhost targets are blocked.">
      {error && <ErrorLine>{error}</ErrorLine>}
      <form onSubmit={create} className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row">
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/hooks/minread" required className="field field-mono" aria-label="Webhook URL" />
          <button className="btn btn-primary" disabled={busy || !url.trim() || events.length === 0}>
            Add webhook
          </button>
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Events to send">
          {WEBHOOK_EVENTS.map((ev) => (
            <label key={ev} className="chip-check">
              <input type="checkbox" checked={events.includes(ev)} onChange={() => toggleEvent(ev)} className="sr-only" />
              <Check />
              {ev}
            </label>
          ))}
        </div>
      </form>
      {secret && <SecretBox title="Signing secret" items={[{ label: "Secret", value: secret }]} />}

      {hooks.length === 0 ? (
        <p className="border border-dashed border-rule-strong px-4 py-5 text-sm text-graphite">No webhooks yet. Add an HTTPS endpoint above to receive events.</p>
      ) : (
        <ul className="border-t border-rule">
          {hooks.map((h) => (
            <li key={h.id} className="space-y-3 border-b border-rule py-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="truncate font-mono text-[0.8rem] text-paper">{h.url}</div>
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="label flex items-center gap-1.5">
                      <span className="dot" style={{ background: h.active ? "var(--added)" : "var(--removed)" }} />
                      {h.active ? "Active" : "Disabled"}
                    </span>
                    {h.events.map((ev) => (
                      <span key={ev} className="label text-faint">
                        {ev}
                      </span>
                    ))}
                    {h.failureCount > 0 && <span className="label text-removed">{h.failureCount} failures in a row</span>}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button className="btn" onClick={() => test(h.id)}>
                    Send test
                  </button>
                  <button className="btn" onClick={() => toggleLog(h.id)}>
                    {logs[h.id] ? "Hide log" : "Deliveries"}
                  </button>
                  <button className="btn" onClick={() => remove(h.id)}>
                    Delete
                  </button>
                </div>
              </div>
              {testResult[h.id] && (
                <p className={`font-mono text-xs ${testResult[h.id].status === "success" ? "text-added" : "text-removed"}`}>
                  Test {testResult[h.id].status}: HTTP {testResult[h.id].responseStatus ?? "-"} after {testResult[h.id].attempts} attempt(s), {testResult[h.id].durationMs} ms
                  {testResult[h.id].error ? `. ${testResult[h.id].error}` : ""}
                </p>
              )}
              {logs[h.id] && (
                <div className="overflow-x-auto border border-rule">
                  <table className="w-full text-left font-mono text-xs">
                    <thead className="bg-panel">
                      <tr className="label">
                        <th className="px-3 py-2 font-normal">When</th>
                        <th className="px-3 font-normal">Event</th>
                        <th className="px-3 font-normal">Result</th>
                        <th className="px-3 font-normal">HTTP</th>
                        <th className="px-3 font-normal">Tries</th>
                      </tr>
                    </thead>
                    <tbody>
                      {logs[h.id]!.length === 0 && (
                        <tr>
                          <td colSpan={5} className="px-3 py-3 text-graphite">
                            No deliveries yet.
                          </td>
                        </tr>
                      )}
                      {logs[h.id]!.map((d) => (
                        <tr key={d.id} className="border-t border-rule text-paper-dim">
                          <td className="px-3 py-2">{new Date(d.at).toLocaleTimeString()}</td>
                          <td className="px-3">{d.event}</td>
                          <td className={`px-3 ${d.status === "success" ? "text-added" : "text-removed"}`}>{d.status}</td>
                          <td className="px-3">{d.responseStatus ?? "-"}</td>
                          <td className="px-3">{d.attempts}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <details className="group">
        <summary className="label flex w-fit cursor-pointer list-none items-center gap-2.5 transition-colors hover:text-paper [&::-webkit-details-marker]:hidden">
          <span aria-hidden className="text-highlighter transition-transform duration-200 group-open:rotate-45">
            +
          </span>
          Verify signatures in your receiver
        </summary>
        <div className="mt-4">
          <Code
            lang="js"
            label="Node.js"
            code={`import { createHmac, timingSafeEqual } from "node:crypto";

// rawBody must be the exact request body string (don't re-serialise parsed JSON)
function verify(secret, headers, rawBody) {
  const ts = headers["x-minread-timestamp"];
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false; // replay protection
  const expected = "v1=" + createHmac("sha256", secret).update(ts + "." + rawBody).digest("hex");
  const given = headers["x-minread-signature"] ?? "";
  return expected.length === given.length && timingSafeEqual(Buffer.from(expected), Buffer.from(given));
}`}
          />
        </div>
      </details>
    </Section>
  );
}

/* ----------------------------------- auto-sync ----------------------------------- */

function SyncSection() {
  const [items, setItems] = useState<SyncItem[]>([]);
  const [repo, setRepo] = useState("");
  const [types, setTypes] = useState<string[]>(["readme"]);
  const [created, setCreated] = useState<{ payloadUrl: string; secret: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setItems((await api<{ data: SyncItem[] }>("/api/v1/sync")).data);
    } catch (e) {
      setError(describeError(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function create(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setCreated(null);
    try {
      const res = await api<SyncItem & { secret: string }>("/api/v1/sync", { method: "POST", json: { repoUrl: repo.trim(), types } });
      setCreated({ payloadUrl: res.payloadUrl, secret: res.secret });
      setRepo("");
      await load();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!window.confirm("Stop auto-syncing this repository?")) return;
    try {
      await api(`/api/v1/sync/${id}`, { method: "DELETE" });
      await load();
    } catch (err) {
      setError(describeError(err));
    }
  }

  const toggle = (t: string) => setTypes((cur) => (cur.includes(t) ? (cur.length > 1 ? cur.filter((x) => x !== t) : cur) : [...cur, t]));

  return (
    <Section eyebrow="Automation" title="Auto-sync on push" subtitle="GitHub calls MinRead on every push and the documents are regenerated automatically. Public repositories only.">
      {error && <ErrorLine>{error}</ErrorLine>}
      <form onSubmit={create} className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row">
          <input value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="https://github.com/owner/repo" required className="field field-mono" aria-label="Repository URL" />
          <button className="btn btn-primary" disabled={busy || !repo.trim()}>
            Create sync
          </button>
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Documents to regenerate">
          {DOC_TYPES.map((t) => (
            <label key={t} className="chip-check">
              <input type="checkbox" checked={types.includes(t)} onChange={() => toggle(t)} className="sr-only" />
              <Check />
              {t}
            </label>
          ))}
        </div>
      </form>
      {created && (
        <div className="space-y-3">
          <SecretBox
            title="GitHub webhook settings"
            items={[
              { label: "Payload URL", value: created.payloadUrl },
              { label: "Secret", value: created.secret },
            ]}
          />
          <p className="text-sm leading-relaxed text-graphite">
            In the repository, open <b className="font-medium text-paper">Settings &rarr; Webhooks &rarr; Add webhook</b>. Paste the URL and secret, set Content type to{" "}
            <code className="font-mono text-xs text-paper">application/json</code>, and choose <b className="font-medium text-paper">Just the push event</b>.
          </p>
        </div>
      )}
      {items.length > 0 && (
        <ul className="border-t border-rule">
          {items.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-rule py-4">
              <div className="min-w-0">
                <div className="text-paper">{s.repo}</div>
                <div className="label mt-1">
                  {s.options.types.join(", ")} &middot; {s.triggerCount} trigger{s.triggerCount === 1 ? "" : "s"} &middot; last {fmt(s.lastTriggeredAt)}
                </div>
              </div>
              <button className="btn" onClick={() => remove(s.id)}>
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

export function DevPortal() {
  const [origin, setOrigin] = useState("https://your-app.vercel.app");
  useEffect(() => setOrigin(window.location.origin), []);
  return (
    <div className="mx-auto max-w-[60rem] pt-14 sm:pt-20">
      <header className="pb-14">
        <p className="label reveal">Developers</p>
        <h1 className="display reveal mt-5 text-[clamp(2.6rem,7.5vw,4.75rem)]" style={{ "--i": 1 } as CSSProperties}>
          Call it from
          <br />
          your own code.
        </h1>
        <p className="lede reveal mt-7 max-w-[40rem]" style={{ "--i": 2 } as CSSProperties}>
          API keys, JSON endpoints, signed webhooks and auto-sync on GitHub push. Every endpoint has a full reference on the{" "}
          <Link href="/docs" className="text-paper underline decoration-highlighter underline-offset-4 hover:text-highlighter">
            API Docs
          </Link>{" "}
          page.
        </p>
      </header>
      <KeySection origin={origin} />
      <WebhooksSection />
      <SyncSection />
    </div>
  );
}
