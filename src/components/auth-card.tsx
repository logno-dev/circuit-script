"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

type Mode = "setup" | "login" | "forgot" | "reset";

const copy: Record<Mode, { eyebrow: string; title: string; subtitle: string; action: string }> = {
  setup: { eyebrow: "FIRST RUN", title: "Create your workspace", subtitle: "Set up the first account for this local Circuit Script installation.", action: "Create workspace" },
  login: { eyebrow: "WELCOME BACK", title: "Sign in", subtitle: "Continue working on your wiring layouts.", action: "Sign in" },
  forgot: { eyebrow: "PASSWORD RESET", title: "Check your inbox", subtitle: "Enter your account email and we’ll send a secure reset link.", action: "Send reset link" },
  reset: { eyebrow: "PASSWORD RESET", title: "Choose a new password", subtitle: "Use at least 10 characters for your new password.", action: "Save new password" },
};

export function AuthCard({ mode }: { mode: Mode }) {
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  useEffect(() => {
    fetch("/api/status").then((response) => response.json()).then((status) => {
      if (mode === "setup" && status.initialized) router.replace(status.user ? "/" : "/login");
      if (mode === "login" && !status.initialized) router.replace("/setup");
      if (status.user && mode !== "reset") router.replace("/");
    });
  }, [mode, router]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    const endpoint = mode === "forgot" ? "forgot" : mode;
    const payload = mode === "reset"
      ? { ...fields, token: new URLSearchParams(window.location.search).get("token") }
      : fields;
    try {
      const response = await fetch(`/api/auth/${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Something went wrong.");
      if (mode === "forgot") setDone(true);
      else router.replace("/");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <div className="auth-brand"><Logo /><span>CIRCUIT SCRIPT</span></div>
      <section className="auth-card">
        <div className="auth-mark"><span /><span /><span /></div>
        <p className="eyebrow">{copy[mode].eyebrow}</p>
        <h1>{done ? "Email sent" : copy[mode].title}</h1>
        <p className="auth-subtitle">{done ? "If an account matches that address, a reset link is on its way." : copy[mode].subtitle}</p>
        {!done && (
          <form onSubmit={submit}>
            {mode === "setup" && <Field label="Your name" name="name" type="text" placeholder="Ada Lovelace" autoComplete="name" />}
            {mode !== "reset" && <Field label="Email" name="email" type="email" placeholder="you@example.com" autoComplete="email" />}
            {(mode === "setup" || mode === "login" || mode === "reset") && (
              <Field label={mode === "reset" ? "New password" : "Password"} name="password" type="password" placeholder="••••••••••" autoComplete={mode === "login" ? "current-password" : "new-password"} />
            )}
            {error && <p className="form-error">{error}</p>}
            <button className="primary-button" disabled={busy}>{busy ? "Working…" : copy[mode].action}<span>→</span></button>
          </form>
        )}
        <div className="auth-links">
          {mode === "login" && <Link href="/forgot-password">Forgot password?</Link>}
          {(mode === "forgot" || done) && <Link href="/login">← Back to sign in</Link>}
        </div>
      </section>
      <p className="local-note"><span>●</span> Data stored locally in SQLite</p>
    </main>
  );
}

function Field(props: { label: string; name: string; type: string; placeholder: string; autoComplete: string }) {
  const { label, ...inputProps } = props;
  return <label className="field"><span>{label}</span><input required minLength={props.type === "password" ? 10 : undefined} {...inputProps} /></label>;
}

export function Logo() {
  return <svg className="logo" viewBox="0 0 34 34" aria-hidden="true"><path d="M7 17h7m6 0h7M14 8v18m6-18v18" /><circle cx="17" cy="17" r="4" /></svg>;
}
