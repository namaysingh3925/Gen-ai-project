"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { api, ApiClientError, describeError, type JobSummary, type JobView } from "@/lib/client";
import { DOC_TYPES, STYLES, type DocType, type Style } from "@/lib/types";
import type { PreparedZip } from "@/lib/zip-client";
import { Markdown } from "./Markdown";
import { ParticleGlobe } from "./ParticleGlobe";
import { ReportBar } from "./ReportBar";
import { ZipDrop } from "./ZipDrop";

const TYPE_META: Record<DocType, { file: string; blurb: string }> = {
  readme: { file: "README.md", blurb: "Overview, install, usage" },
  architecture: { file: "ARCHITECTURE.md", blurb: "Components and a diagram" },
  api: { file: "API.md", blurb: "Endpoints, CLI or functions" },
  contributing: { file: "CONTRIBUTING.md", blurb: "Dev setup and PR flow" },
  changelog: { file: "CHANGELOG.md", blurb: "From recent commits" },
};

const STYLE_LABEL: Record<Style, string> = {
  concise: "Concise",
  standard: "Standard",
  detailed: "Detailed",
  beginner: "Beginner",
};

const EXAMPLES = ["expressjs/express", "pallets/flask", "octocat/Hello-World"];
// Main language in highlighter yellow, the rest in descending greys.
const LANG_SHADES = ["#ffe04b", "#edece8", "#a5a5ab", "#73737a", "#505056", "#3a3a40"];

const stagger = (i: number) => ({ "--i": i }) as CSSProperties;

function Check() {
  return (
    <span className="check" aria-hidden>
      <svg width="9" height="9" viewBox="0 0 10 10">
        <path d="M1.5 5.2 4 7.6 8.6 2.4" fill="none" stroke="currentColor" strokeWidth="1.8" />
      </svg>
    </span>
  );
}

function HealthScore({ before, after }: { before: number | null; after: number | null }) {
  const b = before ?? 0;
  const delta = after !== null ? after - b : null;
  return (
    <div>
      <div className="flex items-end gap-5">
        <div>
          <div className="label mb-1">Before</div>
          <div className="display text-6xl text-graphite line-through decoration-removed/80 decoration-[3px]">{b}</div>
        </div>
        <span aria-hidden className="pb-2 font-mono text-graphite">
          &rarr;
        </span>
        <div>
          <div className="label mb-1">After</div>
          <div className="display text-6xl">{after ?? "-"}</div>
        </div>
        {delta !== null && (
          <span className={`mb-1.5 font-mono text-sm tabular-nums ${delta >= 0 ? "text-added" : "text-removed"}`}>
            {delta >= 0 ? "+" : ""}
            {delta}
          </span>
        )}
      </div>
      <div className="relative mt-6 h-1.5 bg-raised" role="img" aria-label={`README health went from ${b} to ${after ?? "not available"} out of 100`}>
        {after !== null && <div className="absolute inset-y-0 left-0 bg-added transition-[width] duration-700" style={{ width: `${after}%` }} />}
        <div className="absolute -inset-y-1.5 w-0.5 bg-removed" style={{ left: `calc(${b}% - 1px)` }} />
      </div>
      <div className="label mt-2 flex justify-between text-faint">
        <span>0</span>
        <span>100</span>
      </div>
    </div>
  );
}

function Progress({ job, pct }: { job: JobView; pct: number }) {
  return (
    <section className="panel reveal p-5" aria-live="polite">
      <div className="mb-3 flex items-center justify-between gap-4">
        <span className="label text-paper">{job.progress.step}</span>
        <span className="font-mono text-xs tabular-nums text-graphite">{pct}%</span>
      </div>
      <div className="meter" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Generation progress">
        <span style={{ width: `${Math.max(pct, 5)}%` }} />
      </div>
      <p className="mt-3 text-xs text-graphite">
        {job.repo.fullName}: writing {job.options.types.map((t) => TYPE_META[t].file).join(", ")}. This usually takes 10 to 40 seconds.
      </p>
    </section>
  );
}

export function Generator() {
  const [source, setSource] = useState<"github" | "zip">("github");
  const [repoUrl, setRepoUrl] = useState("");
  const [zip, setZip] = useState<PreparedZip | null>(null);
  const [picked, setTypes] = useState<DocType[]>(["readme", "architecture"]);
  const [style, setStyle] = useState<Style>("standard");
  const [language, setLanguage] = useState("English");
  const [token, setToken] = useState("");
  const [job, setJob] = useState<JobView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<DocType>("readme");
  const [raw, setRaw] = useState(false);
  const [copied, setCopied] = useState(false);
  const [history, setHistory] = useState<JobSummary[]>([]);
  const [instruction, setInstruction] = useState("");
  const [refining, setRefining] = useState(false);
  const alive = useRef(true);
  const resultsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const loadHistory = useCallback(async () => {
    try {
      const res = await api<{ data: JobSummary[] }>("/api/v1/docs?limit=12");
      if (alive.current) setHistory(res.data);
    } catch {
      /* history is a nicety; ignore failures */
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const poll = useCallback(async (id: string): Promise<JobView> => {
    const POLL_MS = 2500; // ~24 requests/minute: well inside the per-key rate limit
    let failures = 0;
    let wait = POLL_MS;
    const deadline = Date.now() + 5 * 60_000;
    while (alive.current && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, wait));
      wait = POLL_MS;
      try {
        const j = await api<JobView>(`/api/v1/docs/${id}`);
        if (!alive.current) break;
        setJob(j);
        failures = 0;
        if (j.status === "completed" || j.status === "failed") return j;
      } catch (e) {
        // Rate limited: back off as the server asks and keep waiting - the job itself is still running.
        if (e instanceof ApiClientError && e.status === 429) {
          wait = Math.min(30, e.retryAfter ?? 5) * 1000;
          continue;
        }
        if (++failures >= 4) throw e;
      }
    }
    throw new Error("Timed out waiting for the document set.");
  }, []);

  // A changelog is written from commits, and a ZIP has none. The choice is kept for switching back.
  const available = (t: DocType) => source === "github" || t !== "changelog";
  const types = picked.filter(available);
  const ready = types.length > 0 && (source === "github" ? repoUrl.trim() !== "" : zip !== null);

  const firstDoc = (j: JobView): DocType => DOC_TYPES.find((t) => j.documents[t]) ?? "readme";

  async function generate(e?: FormEvent) {
    e?.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    setJob(null);
    try {
      const options = { types, style, language: language.trim() || "English" };
      const created = source === "zip" && zip ? await upload(zip, options) : await api<JobView>("/api/v1/generate", { method: "POST", json: { repoUrl: repoUrl.trim(), ...options, async: true }, githubToken: token });
      setJob(created);
      const done = await poll(created.id);
      if (done.status === "failed") setError(done.error?.message ?? "Generation failed.");
      else {
        setTab(firstDoc(done));
        setRaw(false);
        setTimeout(() => resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
      }
      void loadHistory();
    } catch (err) {
      setError(describeError(err));
    } finally {
      if (alive.current) setBusy(false);
    }
  }

  function upload(project: PreparedZip, options: { types: DocType[]; style: Style; language: string }) {
    const form = new FormData();
    form.set("file", project.file);
    form.set("name", project.name);
    form.set("types", options.types.join(","));
    form.set("style", options.style);
    form.set("language", options.language);
    form.set("async", "true");
    return api<JobView>("/api/v1/generate/upload", { method: "POST", form });
  }

  async function openFromHistory(id: string) {
    setError(null);
    try {
      const j = await api<JobView>(`/api/v1/docs/${id}`);
      setJob(j);
      setTab(firstDoc(j));
      setRaw(false);
      setTimeout(() => resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    } catch (err) {
      setError(describeError(err));
    }
  }

  async function refine() {
    if (!job || instruction.trim().length < 3 || refining) return;
    setRefining(true);
    setError(null);
    try {
      setJob(await api<JobView>(`/api/v1/docs/${job.id}/refine`, { method: "POST", json: { type: activeTab, instruction: instruction.trim() } }));
      setInstruction("");
    } catch (err) {
      setError(describeError(err));
    } finally {
      setRefining(false);
    }
  }

  const toggleType = (t: DocType) =>
    setTypes((cur) => (cur.includes(t) ? (types.length > 1 ? cur.filter((x) => x !== t) : cur) : [...cur, t]));

  const docs = job ? DOC_TYPES.filter((t) => job.documents[t]) : [];
  const activeTab: DocType = docs.includes(tab) ? tab : (docs[0] ?? "readme");
  const current = job?.documents[activeTab];
  const finished = job?.status === "completed" && docs.length > 0;
  const suggestions = job?.health?.after?.checks.filter((c) => !c.passed) ?? [];
  const pct = job ? Math.round((job.progress.completed / Math.max(1, job.progress.total)) * 100) : 0;
  const sphereProgress = busy ? Math.max(0.06, pct / 100) : finished ? 1 : 0;
  const hasHealth = !!job?.health && !!(job.health.before || job.health.after);

  async function copy() {
    if (!current) return;
    try {
      await navigator.clipboard.writeText(current.markdown);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setError("Clipboard access was denied. Download the Markdown instead.");
    }
  }

  return (
    <div>
      {/* ------------------------------ hero ------------------------------ */}
      <section className="relative">
        {/* Full-bleed stage, like motion.dev: the globe's dust drifts across the whole width. */}
        <div className="globe-stage relative left-1/2 h-[440px] w-screen -translate-x-1/2 sm:h-[600px]">
          <ParticleGlobe busy={busy} progress={sphereProgress} className="absolute inset-0 h-full w-full" />
          <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-b from-transparent to-carbon" />
        </div>
        <div className="column relative -mt-24 sm:-mt-36">
          <p className="label reveal" style={stagger(1)}>
            GitHub or ZIP <span className="text-highlighter">&rarr;</span> PDF, Word, Markdown
          </p>
          <h1 className="display reveal mt-5 text-[clamp(2.75rem,8.5vw,5.25rem)]" style={stagger(2)}>
            Read the code.
            <br />
            Write the docs.
          </h1>
          <p className="lede reveal mt-7 max-w-[38rem]" style={stagger(3)}>
            Paste a GitHub link or upload your project as a ZIP. MinRead reads the code, then Gemini drafts the README, an architecture guide with a diagram, an API reference, a contributing guide or a
            changelog. Download the result as a PDF, a Word document or Markdown.
          </p>
        </div>
      </section>

      {/* ------------------------------ form ------------------------------ */}
      <form onSubmit={generate} className="column reveal mt-14 space-y-9" style={stagger(4)}>
        <fieldset aria-labelledby="source-label">
          <span id="source-label" className="label mb-2 block">
            Project
          </span>
          <div className="segmented sm:grid-cols-2">
            {(["github", "zip"] as const).map((s) => (
              <label key={s}>
                <input type="radio" name="project-source" value={s} checked={source === s} onChange={() => setSource(s)} disabled={busy} className="sr-only" />
                {s === "github" ? "GitHub repository" : "Upload ZIP"}
              </label>
            ))}
          </div>
        </fieldset>

        {source === "zip" && <ZipDrop zip={zip} onChange={setZip} disabled={busy} />}

        <div hidden={source !== "github"}>
          <label htmlFor="repo" className="label mb-2 block">
            Repository
          </label>
          <input
            id="repo"
            value={repoUrl}
            onChange={(e) => setRepoUrl(e.target.value)}
            placeholder="https://github.com/owner/repo"
            autoComplete="off"
            spellCheck={false}
            required={source === "github"}
            className="field field-mono py-4 text-[0.875rem]"
          />
          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2">
            <span className="label text-faint">Try</span>
            {EXAMPLES.map((ex) => (
              <button
                key={ex}
                type="button"
                onClick={() => setRepoUrl(`https://github.com/${ex}`)}
                className="font-mono text-[0.7rem] text-paper-dim underline decoration-rule-strong underline-offset-4 transition-colors hover:text-highlighter hover:decoration-highlighter"
              >
                {ex}
              </button>
            ))}
          </div>
        </div>

        <fieldset aria-labelledby="docs-label">
          <div className="mb-2 flex items-baseline justify-between">
            <span id="docs-label" className="label">
              Documents
            </span>
            <span className="label text-faint">
              {types.length} of {DOC_TYPES.length} selected
            </span>
          </div>
          <div className="cell-grid cell-grid-3">
            {DOC_TYPES.map((t) => (
              <button key={t} type="button" role="checkbox" aria-checked={types.includes(t)} disabled={!available(t)} onClick={() => toggleType(t)} className="cell disabled:cursor-not-allowed disabled:opacity-45">
                <Check />
                <span className="min-w-0">
                  <span className="block font-mono text-[0.75rem] text-paper" style={{ fontVariationSettings: '"wdth" 92' }}>
                    {TYPE_META[t].file}
                  </span>
                  <span className="mt-1 block text-[0.8rem] text-graphite">{available(t) ? TYPE_META[t].blurb : "Needs Git history"}</span>
                </span>
              </button>
            ))}
            <div className="cell-filler" aria-hidden />
          </div>
        </fieldset>

        <div className="grid gap-6 sm:grid-cols-[minmax(0,1fr)_12rem]">
          <fieldset aria-labelledby="style-label">
            <span id="style-label" className="label mb-2 block">
              Style
            </span>
            <div className="segmented">
              {STYLES.map((s) => (
                <label key={s}>
                  {/* Not name="style": it would shadow form.style and crash React when the page is opened by a link. */}
                  <input type="radio" name="doc-style" value={s} checked={style === s} onChange={() => setStyle(s)} className="sr-only" />
                  {STYLE_LABEL[s]}
                </label>
              ))}
            </div>
          </fieldset>
          <div>
            <label htmlFor="lang" className="label mb-2 block">
              Language
            </label>
            <input id="lang" value={language} onChange={(e) => setLanguage(e.target.value)} list="langs" maxLength={40} className="field py-[0.6rem]" />
            <datalist id="langs">
              {["English", "Hindi", "Kannada", "Spanish", "French", "German", "Japanese", "Portuguese"].map((l) => (
                <option key={l} value={l} />
              ))}
            </datalist>
          </div>
        </div>

        <details hidden={source !== "github"} className="group border-t border-rule pt-5">
          <summary className="label flex w-fit cursor-pointer list-none items-center gap-2.5 transition-colors hover:text-paper [&::-webkit-details-marker]:hidden">
            <span aria-hidden className="text-highlighter transition-transform duration-200 group-open:rotate-45">
              +
            </span>
            Private repository
          </summary>
          <div className="mt-4 space-y-2">
            <input
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="GitHub personal access token (read-only)"
              autoComplete="off"
              className="field field-mono"
              aria-label="GitHub personal access token"
            />
            <p className="text-xs text-graphite">Sent only with this request to read the repository. It is never stored or logged.</p>
          </div>
        </details>

        <button type="submit" className="cta" data-busy={busy} disabled={busy || types.length === 0 || (source === "zip" && !zip)}>
          <span className="min-w-0 truncate">{busy ? (job?.progress.step ?? "Starting") : `Generate ${types.length} document${types.length > 1 ? "s" : ""}`}</span>
          <span className="cta-arrow" aria-hidden>
            &rarr;
          </span>
        </button>
      </form>

      {/* ------------------------------ status ------------------------------ */}
      <div className="column mt-6 space-y-4 empty:hidden">
        {error && (
          <div role="alert" className="alert reveal">
            <span className="label mr-3 text-removed">Error</span>
            {error}
          </div>
        )}
        {busy && job && job.status !== "completed" && job.status !== "failed" && <Progress job={job} pct={pct} />}
        {busy && !job && <div className="panel label animate-pulse p-5">Submitting</div>}
      </div>

      {/* ------------------------------ results ------------------------------ */}
      {finished && job && current && (
        <div ref={resultsRef} className="column mt-24 scroll-mt-24">
          <div className="hatch-band mb-12" aria-hidden />

          <header className="reveal space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="label mr-1">Result</span>
              {job.source === "upload" && <span className="tag">ZIP upload</span>}
              {job.cached && <span className="tag">Served from cache</span>}
              {job.warnings.length > 0 && <span className="tag">Partial</span>}
            </div>
            <h2 className="heading text-[clamp(1.9rem,5vw,2.75rem)]">
              {job.repo.url ? (
                <a href={job.repo.url} target="_blank" rel="noopener noreferrer" className="transition-colors hover:text-highlighter">
                  {job.repo.fullName}
                  <span aria-hidden className="ml-2 text-[0.6em] text-graphite">
                    &#8599;
                  </span>
                </a>
              ) : (
                job.repo.fullName
              )}
            </h2>
            {job.repo.description && <p className="max-w-2xl text-paper-dim">{job.repo.description}</p>}
            <ul className="flex flex-wrap gap-x-6 gap-y-1.5 pt-1">
              {[
                ["Branch", job.repo.branch],
                ["Language", job.repo.language],
                ["License", job.repo.license],
                ["Stars", typeof job.repo.stars === "number" ? job.repo.stars.toLocaleString() : null],
                ["Time", job.usage.durationMs > 0 ? `${(job.usage.durationMs / 1000).toFixed(1)}s` : null],
                ["Tokens", job.usage.outputTokens > 0 ? (job.usage.promptTokens + job.usage.outputTokens).toLocaleString() : null],
              ]
                .filter(([, v]) => v)
                .map(([k, v]) => (
                  <li key={k} className="label">
                    <span className="text-faint">{k}</span> <span className="text-paper-dim">{v}</span>
                  </li>
                ))}
            </ul>
          </header>

          <div className={`reveal mt-10 grid border-y border-rule ${hasHealth ? "sm:grid-cols-2" : ""}`} style={stagger(1)}>
            {hasHealth && job.health && (
              <section className="py-8 sm:pr-10">
                <h3 className="label mb-6">README health</h3>
                <HealthScore before={job.health.before?.score ?? 0} after={job.health.after?.score ?? null} />
              </section>
            )}
            {job.analysis && (
              <section className={`py-8 ${hasHealth ? "border-t border-rule sm:border-t-0 sm:border-l sm:pl-10" : ""}`}>
                {job.analysis.stack.length > 0 && (
                  <>
                    <h3 className="label mb-3">Stack</h3>
                    <div className="flex flex-wrap gap-1.5">
                      {job.analysis.stack.slice(0, 10).map((s) => (
                        <span key={s} className="tag">
                          {s}
                        </span>
                      ))}
                    </div>
                  </>
                )}
                {job.analysis.languages.length > 0 && (
                  <>
                    <h3 className="label mb-3 mt-7">Languages</h3>
                    <div className="flex h-2 gap-px" role="img" aria-label="Language breakdown">
                      {job.analysis.languages.map((l, i) => (
                        <div key={l.name} style={{ width: `${l.percent}%`, background: LANG_SHADES[i % LANG_SHADES.length] }} title={`${l.name} ${l.percent}%`} />
                      ))}
                    </div>
                    <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
                      {job.analysis.languages.map((l, i) => (
                        <li key={l.name} className="label flex items-center gap-1.5">
                          <span className="dot" style={{ background: LANG_SHADES[i % LANG_SHADES.length] }} />
                          <span className="text-paper-dim">{l.name}</span> {l.percent}%
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                <p className="mt-6 text-xs text-graphite">
                  Analysed {job.analysis.analyzedFiles.length} of {job.analysis.fileCount.toLocaleString()} files
                  {job.analysis.treeTruncated ? " (GitHub truncated the repository tree)" : ""}.
                </p>
              </section>
            )}
          </div>

          {job.warnings.length > 0 && (
            <div role="status" className="notice mt-6">
              <span className="label mb-1 block text-highlighter">Some documents were skipped</span>
              <ul className="ml-5 list-disc text-paper-dim">
                {job.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          <ReportBar job={job} docs={docs} active={activeTab} fileOf={(t) => TYPE_META[t].file} />

          <section className="panel reveal mt-10" style={stagger(2)}>
            <div className="flex flex-wrap items-stretch justify-between border-b border-rule">
              <div role="tablist" aria-label="Generated documents" className="flex flex-wrap">
                {docs.map((t) => (
                  <button
                    key={t}
                    role="tab"
                    aria-selected={t === activeTab}
                    onClick={() => setTab(t)}
                    className={`relative border-r border-rule px-4 py-3.5 font-mono text-[0.7rem] transition-colors ${t === activeTab ? "bg-carbon text-paper" : "text-graphite hover:text-paper"}`}
                  >
                    {t === activeTab && <span aria-hidden className="absolute inset-x-0 top-0 h-px bg-highlighter" />}
                    {TYPE_META[t].file}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center px-2 py-1.5">
                <button onClick={() => setRaw(!raw)} className="btn btn-ghost">
                  {raw ? "Preview" : "Markdown"}
                </button>
                <button onClick={copy} className="btn btn-ghost">
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
            </div>
            <div className="max-h-[72vh] overflow-auto bg-carbon px-5 py-8 sm:px-10 sm:py-10">
              {raw ? <pre className="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-paper-dim">{current.markdown}</pre> : <Markdown>{current.markdown}</Markdown>}
            </div>
            <div className="flex flex-col gap-2 border-t border-rule p-3 sm:flex-row">
              <label htmlFor="refine" className="sr-only">
                Refine this document
              </label>
              <div className="relative min-w-0 flex-1">
                <span aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-sm text-highlighter">
                  &gt;
                </span>
                <input
                  id="refine"
                  value={instruction}
                  onChange={(e) => setInstruction(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && void refine()}
                  maxLength={500}
                  placeholder={`Refine ${TYPE_META[activeTab].file}: "make the install section shorter"`}
                  className="field field-mono pl-9"
                />
              </div>
              <button onClick={() => void refine()} disabled={refining || instruction.trim().length < 3} className="btn">
                {refining ? "Refining" : "Refine"}
              </button>
            </div>
          </section>

          {suggestions.length > 0 && activeTab === "readme" && (
            <details className="group mt-6 border border-rule">
              <summary className="label flex cursor-pointer list-none items-center justify-between px-4 py-3.5 transition-colors hover:text-paper [&::-webkit-details-marker]:hidden">
                README health: {suggestions.length} suggestion{suggestions.length > 1 ? "s" : ""} left
                <span aria-hidden className="text-highlighter transition-transform duration-200 group-open:rotate-45">
                  +
                </span>
              </summary>
              <ul className="space-y-2.5 border-t border-rule px-4 py-4 text-sm">
                {suggestions.map((s) => (
                  <li key={s.id} className="flex gap-3">
                    <span aria-hidden className="font-mono text-highlighter">
                      +
                    </span>
                    <span>
                      <span className="text-paper">{s.label}.</span> <span className="text-graphite">{s.hint}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}

      {/* ------------------------------ history ------------------------------ */}
      {history.length > 0 && (
        <section className="column mt-24">
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="label">Recent generations</h2>
            <span className="label text-faint">{history.length}</span>
          </div>
          <ul className="border-t border-rule">
            {history.map((h) => (
              <li key={h.id} className="border-b border-rule">
                <button
                  onClick={() => void openFromHistory(h.id)}
                  className="group grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 px-1 py-4 text-left transition-colors hover:bg-panel sm:grid-cols-[minmax(0,1fr)_10rem_5rem_6rem_5.5rem]"
                >
                  <span className="min-w-0 truncate text-[0.95rem] text-paper transition-colors group-hover:text-highlighter">{h.repo.fullName}</span>
                  <span className="label hidden truncate sm:block">{h.types.join(", ")}</span>
                  <span className="hidden font-mono text-xs tabular-nums text-graphite sm:block">
                    {h.health?.after != null ? `${h.health.before ?? 0} → ${h.health.after}` : ""}
                  </span>
                  <span className="label flex items-center gap-2">
                    <span className="dot" style={{ background: h.status === "completed" ? "var(--added)" : h.status === "failed" ? "var(--removed)" : "var(--highlighter)" }} />
                    {h.status}
                  </span>
                  <time dateTime={h.createdAt} className="label hidden text-right sm:block">
                    {new Date(h.createdAt).toLocaleDateString()}
                  </time>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
