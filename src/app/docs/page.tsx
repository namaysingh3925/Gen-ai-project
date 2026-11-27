import type { Metadata } from "next";
import Link from "next/link";
import { SwaggerUI } from "@/components/SwaggerUI";

export const metadata: Metadata = { title: "API Docs - RepoScribe" };

const STEPS = [
  { title: "Get a key", body: <>Open the <Link href="/developers" className="text-paper underline decoration-highlighter underline-offset-4 hover:text-highlighter">Developers</Link> page and copy your key.</> },
  { title: "Authorize", body: <>Click <b className="font-medium text-paper">Authorize</b> below and paste the key.</> },
  { title: "Try it out", body: <>Open any endpoint and press <b className="font-medium text-paper">Try it out</b> to send a real request.</> },
];

export default function DocsPage() {
  return (
    <div className="mx-auto max-w-[60rem] pt-14 sm:pt-20">
      <header className="pb-12">
        <p className="label reveal">API reference</p>
        <h1 className="display reveal mt-5 text-[clamp(2.6rem,7.5vw,4.75rem)]">
          Everything the app does,
          <br />
          over REST.
        </h1>
        <p className="lede reveal mt-7 max-w-[40rem]">
          Every request and response is described below. The machine-readable spec is at{" "}
          <a href="/api/v1/openapi.json" className="font-mono text-[0.9em] text-paper underline decoration-highlighter underline-offset-4 hover:text-highlighter">
            /api/v1/openapi.json
          </a>
          .
        </p>
      </header>

      {/* These three steps really are a sequence, so they are numbered. */}
      <ol className="cell-grid mb-12 sm:grid-cols-3">
        {STEPS.map((s, i) => (
          <li key={s.title} className="bg-carbon p-5">
            <span className="font-mono text-xs text-highlighter">{i + 1}</span>
            <h2 className="heading mt-3 text-lg">{s.title}</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-graphite">{s.body}</p>
          </li>
        ))}
      </ol>

      <SwaggerUI />
    </div>
  );
}
