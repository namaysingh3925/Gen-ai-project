"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type InputHTMLAttributes, type ReactNode } from "react";
import { AccountError, logIn, signUp, useAccount, type Field } from "@/lib/account-client";
import { Mark } from "./Mark";

const COPY = {
  login: {
    tag: "Account / Log in",
    title: "Log in to MinRead",
    subtitle: "Use the email and password you signed up with.",
    submit: "Log in",
    busy: "Logging in",
    prompt: "New to MinRead?",
    other: { href: "/signup", label: "Create an account" },
  },
  signup: {
    tag: "Account / Sign up",
    title: "Create your MinRead account",
    subtitle: "Free to use. No card, no confirmation email.",
    submit: "Create account",
    busy: "Creating account",
    prompt: "Already have an account?",
    other: { href: "/login", label: "Log in" },
  },
} as const;

type Errors = Partial<Record<Field, string>>;

const stagger = (i: number) => ({ "--i": i }) as CSSProperties;

function Chevron() {
  return (
    <svg aria-hidden className="cta-arrow" width="14" height="14" viewBox="0 0 14 14" fill="none">
      <path d="m5 2.5 4.5 4.5L5 11.5" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  name: Field;
  label: string;
  error?: string;
  hint?: string;
  action?: ReactNode;
}

function Input({ name, label, error, hint, action, ...rest }: InputProps) {
  const note = error ?? hint;
  return (
    <div>
      <div className="mb-2.5 flex items-center justify-between gap-4">
        <label htmlFor={`auth-${name}`} className="label">
          {label}
        </label>
        {action}
      </div>
      <input
        {...rest}
        id={`auth-${name}`}
        name={name}
        aria-invalid={error ? true : undefined}
        aria-describedby={note ? `auth-${name}-note` : undefined}
        className="field auth-field"
      />
      {note && (
        <p id={`auth-${name}-note`} className={`mt-2 text-[0.8125rem] ${error ? "text-removed" : "text-graphite"}`}>
          {note}
        </p>
      )}
    </div>
  );
}

function validate(mode: keyof typeof COPY, v: Record<Field, string>): Errors {
  const errors: Errors = {};
  if (mode === "signup" && !v.name.trim()) errors.name = "Enter your name.";
  if (!/^\S+@\S+\.\S+$/.test(v.email.trim())) errors.email = "Enter a valid email address.";
  if (!v.password) errors.password = "Enter your password.";
  else if (mode === "signup" && v.password.length < 8) errors.password = "Use at least 8 characters.";
  return errors;
}

export function AuthForm({ mode }: { mode: keyof typeof COPY }) {
  const copy = COPY[mode];
  const router = useRouter();
  const account = useAccount();
  const form = useRef<HTMLFormElement>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [visible, setVisible] = useState(false);

  // Covers both a fresh log in and someone who opens this page while already logged in.
  useEffect(() => {
    if (account) router.replace("/");
  }, [account, router]);

  function fail(next: Errors, text: string | null) {
    setErrors(next);
    setMessage(text);
    const first = (["name", "email", "password"] as const).find((f) => next[f]);
    if (first) form.current?.querySelector<HTMLInputElement>(`[name="${first}"]`)?.focus();
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const data = new FormData(e.currentTarget);
    const get = (f: Field) => String(data.get(f) ?? "");
    const values = { name: get("name"), email: get("email"), password: get("password") };

    const invalid = validate(mode, values);
    if (Object.keys(invalid).length) return fail(invalid, null);

    fail({}, null);
    setBusy(true);
    try {
      await (mode === "signup" ? signUp(values) : logIn({ email: values.email, password: values.password }));
    } catch (err) {
      setBusy(false);
      if (err instanceof AccountError) fail(err.fields, err.message || null);
      else fail({}, "Something went wrong. Try again.");
    }
  }

  const clear = (f: Field) => () => setErrors((cur) => (cur[f] ? { ...cur, [f]: undefined } : cur));

  return (
    <div className="flex justify-center pt-12 sm:pt-20">
      <section className="reveal w-full max-w-[31.25rem] bg-panel px-6 py-9 sm:px-[3.125rem] sm:py-12" style={stagger(0)} aria-labelledby="auth-title">
        <div className="flex items-center justify-between gap-4">
          <Mark />
          <span className="label flex items-center gap-2.5">
            <span aria-hidden className="dot bg-highlighter" />
            {copy.tag}
          </span>
        </div>

        <h1 id="auth-title" className="heading mt-10 text-[1.75rem] sm:text-[2.125rem]">
          {copy.title}
        </h1>
        <p className="mt-3.5 text-[0.9375rem] leading-normal text-graphite">{copy.subtitle}</p>

        <form ref={form} onSubmit={submit} noValidate className="mt-8 space-y-6">
          {message && (
            <p role="alert" className="alert">
              {message}
            </p>
          )}
          {mode === "signup" && <Input name="name" label="Name" autoComplete="name" placeholder="Your name" maxLength={60} error={errors.name} onInput={clear("name")} />}
          <Input name="email" label="Email" type="email" inputMode="email" autoComplete="email" placeholder="you@example.com" error={errors.email} onInput={clear("email")} />
          <Input
            name="password"
            label="Password"
            type={visible ? "text" : "password"}
            autoComplete={mode === "signup" ? "new-password" : "current-password"}
            maxLength={200}
            error={errors.password}
            hint={mode === "signup" ? "At least 8 characters" : undefined}
            onInput={clear("password")}
            action={
              <button type="button" className="label hover:text-paper" aria-controls="auth-password" aria-pressed={visible} onClick={() => setVisible(!visible)}>
                {visible ? "Hide" : "Show"}
                <span className="sr-only"> password</span>
              </button>
            }
          />
          <button type="submit" className="cta auth-cta" disabled={busy} data-busy={busy}>
            {busy ? copy.busy : copy.submit}
            <Chevron />
          </button>
        </form>

        <p className="mt-6 border-t border-rule pt-6 text-sm text-graphite">
          {copy.prompt}{" "}
          <Link href={copy.other.href} className="font-semibold text-paper hover:text-highlighter">
            {copy.other.label} <span aria-hidden>&rsaquo;</span>
          </Link>
        </p>
      </section>
    </div>
  );
}
