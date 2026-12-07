"use client";

import { useState } from "react";
import { MailCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** Email sign-in link for the My notes page. */
export function NotesSignIn({ next, churchName }: { next: string; churchName: string }) {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setState("sending");
    setError(null);
    const res = await fetch("/api/watch/auth/sign-in", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, next }),
    }).catch(() => null);
    if (res?.ok) {
      setState("sent");
      return;
    }
    const body = (await res?.json().catch(() => null)) as { error?: string } | null;
    setError(body?.error ?? "We couldn't send your sign-in link. Please try again.");
    setState("idle");
  };

  if (state === "sent") {
    return (
      <div className="flex flex-col items-center gap-2 rounded-2xl border border-border bg-card px-6 py-10 text-center">
        <MailCheck className="size-8 text-muted-foreground" aria-hidden />
        <p className="text-[15px] font-semibold">Check your email</p>
        <p className="text-sm text-muted-foreground">We sent a sign-in link to {email}. Open it on this device.</p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-6">
      <div className="flex flex-col gap-1">
        <p className="text-[15px] font-semibold">Log in to see your notes</p>
        <p className="text-sm text-muted-foreground">
          Use the same email as the {churchName} app. We&apos;ll send you a link, no password needed.
        </p>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="notes-email">Email</Label>
        <Input
          id="notes-email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <Button type="submit" disabled={state === "sending"}>
        {state === "sending" ? "Sending…" : "Email me a sign-in link"}
      </Button>
    </form>
  );
}
