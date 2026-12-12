"use client";

import { useEffect, useId, useRef, useState } from "react";
import { HandHeart } from "lucide-react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PRAYER_BODY_MAX, type WatchPageData } from "@/lib/watch/types";
import { cn } from "@/lib/utils";

import { Turnstile, type TurnstileHandle } from "./turnstile";

type Visibility = "prayer_team" | "pastor_only";

export const primaryButtonClass =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-[10px] bg-[var(--watch-accent)] px-5 text-[15px] font-semibold text-[var(--watch-accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background motion-reduce:transition-none";

export const secondaryButtonClass =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-[10px] border border-border bg-background px-4 text-sm font-semibold transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none";

/**
 * A prayer request to the church. Never needs an account. The request text
 * only ever travels in the POST body: never a URL, never the console.
 *
 * The tab opens on a short welcome and one "Submit prayer request" button;
 * the form opens below it on the same tab. After sending, the form closes and
 * the thank-you stays, with a button to send another.
 */
export function PrayTab({ data }: { data: WatchPageData }) {
  const { church, member, subject } = data;
  const [name, setName] = useState(member?.displayName ?? "");
  const [email, setEmail] = useState(member?.email ?? "");
  const [phone, setPhone] = useState("");
  const [body, setBody] = useState("");
  const [visibility, setVisibility] = useState<Visibility>("prayer_team");
  const [wantsContact, setWantsContact] = useState(false);
  const [website, setWebsite] = useState("");
  const [token, setToken] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "sending">("idle");
  /** Who the last request went to. The form stays on screen for another one. */
  const [sentTo, setSentTo] = useState<Visibility | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [field, setField] = useState<"body" | "contact" | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const turnstileRef = useRef<TurnstileHandle>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const openButtonRef = useRef<HTMLButtonElement>(null);
  const thanksRef = useRef<HTMLDivElement>(null);
  /** Where focus goes once the form opens or closes: never lost to <body>. */
  const focusNext = useRef<"form" | "open" | "thanks" | null>(null);
  const id = useId();
  const needsCheck = Boolean(data.turnstileSiteKey) && !member;

  const remaining = PRAYER_BODY_MAX - body.length;

  useEffect(() => {
    const target = focusNext.current;
    focusNext.current = null;
    if (target === "form") nameRef.current?.focus();
    else if (target === "thanks") thanksRef.current?.focus();
    else if (target === "open") openButtonRef.current?.focus();
  }, [formOpen]);

  const openForm = () => {
    setError(null);
    setField(null);
    setSentTo(null);
    focusNext.current = "form";
    setFormOpen(true);
  };

  const closeForm = () => {
    setError(null);
    setField(null);
    focusNext.current = "open";
    setFormOpen(false);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setField(null);
    setSentTo(null);
    if (!body.trim()) {
      setField("body");
      setError("Please write your request.");
      return;
    }
    if (wantsContact && !email.trim() && !phone.trim()) {
      setField("contact");
      setError("Add an email or phone number so someone can get in touch.");
      return;
    }
    if (needsCheck && !token) {
      setError("Please complete the check below, then send again.");
      return;
    }
    setState("sending");
    try {
      const res = await fetch("/api/watch/prayer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug: church.slug,
          name: name.trim() || null,
          email: email.trim() || null,
          phone: wantsContact ? phone.trim() || null : null,
          body: body.trim(),
          visibility,
          wantsContact,
          streamEventId: subject?.streamEventId ?? null,
          recordingId: subject?.recordingId ?? null,
          website,
          turnstileToken: needsCheck ? token : null,
        }),
      });
      const result = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !result.ok) {
        setState("idle");
        turnstileRef.current?.reset();
        setError(
          res.status === 429
            ? "You've sent a few requests just now. Please wait a few minutes and try again."
            : result.error ?? "We couldn't send your request. Please try again.",
        );
        return;
      }
      // Stay on the prayer page with the thank-you: clear the request, keep
      // name and email for another one.
      setSentTo(visibility);
      setBody("");
      setWantsContact(false);
      setPhone("");
      setToken(null);
      setState("idle");
      focusNext.current = "thanks";
      setFormOpen(false);
    } catch {
      setState("idle");
      setError("We couldn't reach the church. Check your connection and try again.");
    }
  };

  const thanks = sentTo ? (
    <div
      ref={thanksRef}
      tabIndex={-1}
      role="status"
      className="flex items-start gap-3 rounded-xl border border-border bg-muted/50 px-4 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <HandHeart aria-hidden className="mt-0.5 size-5 shrink-0 text-[var(--watch-accent-ink)]" strokeWidth={1.75} />
      <p className="text-sm leading-relaxed">
        <span className="font-semibold">Thank you for sharing.</span>{" "}
        {sentTo === "pastor_only"
          ? `Your request was sent to the ${church.name} pastor.`
          : `Your request was sent to the ${church.name} prayer team.`}
      </p>
    </div>
  ) : null;

  const intro = (
    <p className="text-[15px] leading-relaxed text-muted-foreground">
      Share what&apos;s on your heart. The {church.name} prayer team will pray for you this week.
    </p>
  );

  if (!formOpen) {
    return (
      <div className="flex flex-col gap-5">
        {thanks}
        <div className="flex flex-col items-center gap-4 rounded-2xl border border-border bg-muted/30 px-5 py-8 text-center">
          <span
            aria-hidden
            className="flex size-12 items-center justify-center rounded-full bg-[var(--watch-accent)] text-[var(--watch-accent-fg)]"
          >
            <HandHeart className="size-6" strokeWidth={1.75} />
          </span>
          <h2 className="font-heading text-lg font-bold leading-snug">How can we pray for you?</h2>
          {intro}
          <button
            ref={openButtonRef}
            type="button"
            onClick={openForm}
            className={cn(primaryButtonClass, "w-full sm:w-auto")}
          >
            {sentTo ? "Send another prayer request" : "Submit prayer request"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5" aria-label="Prayer request">
      {intro}

      <div className="grid gap-4">
        <div className="space-y-2">
          <Label htmlFor={`${id}-name`}>
            Name <span className="font-normal text-muted-foreground">(optional)</span>
          </Label>
          <Input
            ref={nameRef}
            id={`${id}-name`}
            autoComplete="name"
            value={name}
            maxLength={120}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${id}-email`}>
            Email {wantsContact ? null : <span className="font-normal text-muted-foreground">(optional)</span>}
          </Label>
          <Input
            id={`${id}-email`}
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            value={email}
            maxLength={254}
            onChange={(event) => setEmail(event.target.value)}
            aria-invalid={field === "contact" ? true : undefined}
          />
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor={`${id}-body`}>Your request</Label>
        <Textarea
          id={`${id}-body`}
          value={body}
          rows={5}
          maxLength={PRAYER_BODY_MAX}
          required
          aria-invalid={field === "body" ? true : undefined}
          aria-describedby={`${id}-count`}
          onChange={(event) => setBody(event.target.value)}
          className="min-h-[132px] resize-y"
        />
        <p
          id={`${id}-count`}
          className={cn("text-right text-xs tabular-nums text-muted-foreground", remaining < 100 && "text-foreground")}
          aria-live={remaining < 100 ? "polite" : "off"}
        >
          {body.length.toLocaleString("en-US")} / {PRAYER_BODY_MAX.toLocaleString("en-US")}
        </p>
      </div>

      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium">Who should see it?</legend>
        {(
          [
            ["prayer_team", "Share with the prayer team", "The team that prays for requests each week."],
            ["pastor_only", "Pastor only", "Kept private to the pastor."],
          ] as const
        ).map(([value, label, hint]) => (
          <label
            key={value}
            className={cn(
              "flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-border px-4 py-3 transition-colors hover:bg-muted/60 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring motion-reduce:transition-none",
              visibility === value && "border-[var(--watch-accent-ink)] bg-muted/40",
            )}
          >
            <input
              type="radio"
              name={`${id}-visibility`}
              value={value}
              checked={visibility === value}
              onChange={() => setVisibility(value)}
              className="mt-0.5 size-4 accent-[var(--watch-accent)]"
            />
            <span className="flex flex-col">
              <span className="text-sm font-medium">{label}</span>
              <span className="text-xs text-muted-foreground">{hint}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <div className="space-y-3">
        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium">
          <input
            type="checkbox"
            checked={wantsContact}
            onChange={(event) => setWantsContact(event.target.checked)}
            className="size-4 accent-[var(--watch-accent)]"
          />
          I&apos;d like someone to contact me
        </label>
        {wantsContact ? (
          <div className="space-y-2">
            <Label htmlFor={`${id}-phone`}>Phone</Label>
            <Input
              id={`${id}-phone`}
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              value={phone}
              maxLength={40}
              onChange={(event) => setPhone(event.target.value)}
              aria-invalid={field === "contact" ? true : undefined}
            />
            <p className="text-xs text-muted-foreground">An email or a phone number is enough.</p>
          </div>
        ) : null}
      </div>

      {/* Honeypot: hidden from people and assistive tech. */}
      <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label>
          Website
          <input
            type="text"
            name="website"
            tabIndex={-1}
            autoComplete="off"
            value={website}
            onChange={(event) => setWebsite(event.target.value)}
          />
        </label>
      </div>

      {needsCheck && data.turnstileSiteKey ? (
        <Turnstile ref={turnstileRef} siteKey={data.turnstileSiteKey} onToken={setToken} />
      ) : null}

      {error ? (
        <p role="alert" className="rounded-xl bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {/* Pinned to the bottom of the panel so it is never hidden below the fold. */}
      <div className="sticky -bottom-5 z-10 -mx-4 flex gap-2 border-t border-border bg-card px-4 py-3 sm:-mx-5 sm:px-5">
        <button type="button" onClick={closeForm} disabled={state === "sending"} className={secondaryButtonClass}>
          Cancel
        </button>
        <button type="submit" disabled={state === "sending"} className={cn(primaryButtonClass, "flex-1")}>
          {state === "sending" ? "Sending…" : "Send prayer request"}
        </button>
      </div>
    </form>
  );
}
