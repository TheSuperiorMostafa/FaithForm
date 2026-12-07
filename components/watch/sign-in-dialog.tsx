"use client";

import { useEffect, useId, useState } from "react";
import { Mail, MailCheck } from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export type SignInReason = "notes" | "remind" | "general";

const COPY: Record<SignInReason, (church: string) => { title: string; description: string }> = {
  notes: () => ({
    title: "Log in to save your notes",
    description: "Your notes stay with you on the web and in the FaithForm app.",
  }),
  remind: () => ({
    title: "Log in to get a reminder",
    description: "We'll email you shortly before the service starts.",
  }),
  general: (church) => ({
    title: `Log in to ${church}`,
    description: "Save sermon notes, get service reminders and pick up where you left off in the app.",
  }),
};

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="size-5" aria-hidden>
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1Z" />
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23Z" />
      <path fill="#FBBC05" d="M5.84 14.1A6.6 6.6 0 0 1 5.5 12c0-.73.13-1.44.34-2.1V7.06H2.18A11 11 0 0 0 1 12c0 1.78.43 3.45 1.18 4.94l3.66-2.84Z" />
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15A10.96 10.96 0 0 0 12 1 11 11 0 0 0 2.18 7.06l3.66 2.84C6.71 7.3 9.14 5.38 12 5.38Z" />
    </svg>
  );
}

function AppleMark() {
  return (
    <svg viewBox="0 0 24 24" className="size-5" aria-hidden fill="currentColor">
      <path d="M16.37 12.6c-.02-2.25 1.84-3.33 1.92-3.38-1.05-1.53-2.68-1.74-3.26-1.76-1.39-.14-2.71.82-3.41.82-.71 0-1.79-.8-2.94-.78-1.51.02-2.9.88-3.68 2.23-1.57 2.72-.4 6.75 1.13 8.96.75 1.08 1.64 2.29 2.8 2.25 1.13-.05 1.55-.73 2.91-.73 1.36 0 1.74.73 2.93.71 1.21-.02 1.98-1.1 2.72-2.18.86-1.25 1.21-2.46 1.23-2.52-.03-.01-2.36-.9-2.38-3.58Zm-2.24-6.6c.62-.75 1.04-1.8.93-2.84-.9.04-1.98.6-2.62 1.35-.58.66-1.08 1.72-.95 2.74 1 .08 2.02-.51 2.64-1.25Z" />
    </svg>
  );
}

export function SignInDialog({
  open,
  onOpenChange,
  reason,
  churchName,
  nextPath,
  oauthProviders,
  notice,
  themeStyle,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reason: SignInReason;
  churchName: string;
  /** Where the link brings the member back to. */
  nextPath: string;
  oauthProviders: ("google" | "apple")[];
  /** Shown above the form, e.g. when a link has expired. */
  notice?: string | null;
  /** The shell's accent variables; the dialog renders outside the shell. */
  themeStyle?: React.CSSProperties;
}) {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);
  const emailId = useId();
  const errorId = useId();
  const copy = COPY[reason](churchName);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setState((current) => (current === "sending" ? "idle" : current));
  }, [open]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const value = email.trim();
    if (!/^\S+@\S+\.\S+$/.test(value)) {
      setError("Please enter a valid email address.");
      return;
    }
    setState("sending");
    setError(null);
    try {
      const res = await fetch("/api/watch/auth/sign-in", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: value, next: nextPath }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setState("idle");
        setError(
          res.status === 429
            ? body.error ?? "Please wait a minute before asking for another link."
            : body.error ?? "We couldn't send your sign-in link. Please try again.",
        );
        return;
      }
      setState("sent");
    } catch {
      setState("idle");
      setError("We couldn't reach FaithForm. Check your connection and try again.");
    }
  };

  const oauthHref = (provider: "google" | "apple") =>
    `/api/watch/auth/oauth?provider=${provider}&next=${encodeURIComponent(nextPath)}`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] max-w-md"
        aria-labelledby={`${emailId}-title`}
        style={themeStyle}
      >
        {state === "sent" ? (
          <div className="flex min-h-0 flex-auto flex-col overflow-y-auto px-6 pb-6 pt-10 text-center">
            <span
              aria-hidden
              className="mx-auto mb-4 flex size-12 items-center justify-center rounded-2xl bg-muted text-foreground"
            >
              <MailCheck className="size-6" strokeWidth={1.75} />
            </span>
            <h2 id={`${emailId}-title`} className="font-heading text-xl font-semibold">
              Check your email for a sign-in link
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              We sent it to <span className="font-medium text-foreground">{email.trim()}</span>. Open it on
              this device and you&apos;ll come right back here.
            </p>
            <div className="mt-6 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                className="inline-flex min-h-11 items-center justify-center rounded-[10px] bg-[var(--watch-accent)] px-5 text-[15px] font-semibold text-[var(--watch-accent-fg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                Back to the service
              </button>
              <button
                type="button"
                onClick={() => setState("idle")}
                className="inline-flex min-h-11 items-center justify-center rounded-[10px] px-5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                Use a different email
              </button>
            </div>
          </div>
        ) : (
          <>
            <DialogHeader className="pr-14">
              <DialogTitle id={`${emailId}-title`}>{copy.title}</DialogTitle>
              <DialogDescription>{copy.description}</DialogDescription>
            </DialogHeader>
            <form onSubmit={submit} noValidate className="flex min-h-0 flex-auto flex-col">
              <div className="min-h-0 flex-auto space-y-4 overflow-y-auto px-6 py-5">
                {notice ? (
                  <p role="status" className="rounded-xl bg-muted px-4 py-3 text-sm">
                    {notice}
                  </p>
                ) : null}
                <div className="space-y-2">
                  <Label htmlFor={emailId}>Email</Label>
                  <Input
                    id={emailId}
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? errorId : undefined}
                    placeholder="you@example.com"
                  />
                  {error ? (
                    <p id={errorId} role="alert" className="text-sm text-destructive">
                      {error}
                    </p>
                  ) : (
                    <p className="text-sm text-muted-foreground">We&apos;ll email you a link. No password needed.</p>
                  )}
                </div>
                {oauthProviders.length > 0 ? (
                  <>
                    <div className="flex items-center gap-3 text-xs text-muted-foreground">
                      <span className="h-px flex-1 bg-border" />
                      or
                      <span className="h-px flex-1 bg-border" />
                    </div>
                    <div className="flex flex-col gap-2">
                      {oauthProviders.includes("google") ? (
                        <a
                          href={oauthHref("google")}
                          className="inline-flex min-h-11 items-center justify-center gap-2.5 rounded-[10px] border border-border bg-background px-4 text-[15px] font-semibold hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <GoogleMark />
                          Continue with Google
                        </a>
                      ) : null}
                      {oauthProviders.includes("apple") ? (
                        <a
                          href={oauthHref("apple")}
                          className="inline-flex min-h-11 items-center justify-center gap-2.5 rounded-[10px] border border-border bg-background px-4 text-[15px] font-semibold hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <AppleMark />
                          Continue with Apple
                        </a>
                      ) : null}
                    </div>
                  </>
                ) : null}
              </div>
              <div className="shrink-0 border-t border-border px-6 py-4">
                <button
                  type="submit"
                  disabled={state === "sending"}
                  className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-[10px] bg-[var(--watch-accent)] px-5 text-[15px] font-semibold text-[var(--watch-accent-fg)] transition-opacity disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none"
                >
                  <Mail className="size-4" aria-hidden />
                  {state === "sending" ? "Sending…" : "Email me a sign-in link"}
                </button>
              </div>
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
