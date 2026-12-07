"use client";

import { useId, useState, useTransition } from "react";
import Link from "next/link";
import { ChevronDown, Copy, ExternalLink, MonitorPlay } from "lucide-react";
import { toast } from "sonner";

import {
  saveWatchPageSettings,
  type WatchSettingsField,
} from "@/app/dashboard/live-streaming/watch-settings-actions";
import { AdvancedSection } from "@/components/ui/advanced-section";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { formatCents } from "@/lib/finance/money";
import { cn } from "@/lib/utils";
import type { WatchDefaultTab, WatchSettings } from "@/lib/watch/types";

/** Static words, shared with the loading skeleton so both read the same. */
export const WATCH_CARD_TITLE = "Your watch page";
export const WATCH_CARD_DESCRIPTION =
  "Where people watch your services, send a prayer request, give and take notes.";

const RETENTION_OPTIONS = [
  { value: 30, label: "30 days" },
  { value: 90, label: "90 days" },
  { value: 180, label: "180 days" },
  { value: 365, label: "365 days (a year)" },
];

const TAB_OPTIONS: { value: WatchDefaultTab; label: string }[] = [
  { value: "auto", label: "Automatic: Notes during a service, Schedule otherwise" },
  { value: "pray", label: "Pray" },
  { value: "give", label: "Give" },
  { value: "schedule", label: "Schedule" },
  { value: "notes", label: "Notes" },
];

const TAB_HINT = "Automatic suits most churches.";

const FIELD_NAMES: { key: keyof WatchSettings; label: string }[] = [
  { key: "prayerEmail", label: "where prayer requests go" },
  { key: "prayerRetentionDays", label: "how long prayer requests are kept" },
  { key: "notesTemplateEnabled", label: "the sermon outline in notes" },
  { key: "defaultTab", label: "the first tab" },
  { key: "externalGivingUrl", label: "the giving link" },
  { key: "streamSource", label: "where the video comes from" },
  { key: "youtubeLiveUrl", label: "the YouTube live link" },
];

function listWords(words: string[]): string {
  if (words.length <= 1) return words.join("");
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

export type WatchPageStatsView = {
  prayerRequests: number;
  givenCents: number | null;
  noteTakers: number;
};

type Props = {
  initial: WatchSettings;
  watchUrl: string;
  churchEmail: string | null;
  usesFaithFormGiving: boolean;
  stats: WatchPageStatsView;
};

const SECTION_CLASS =
  "flex flex-col gap-6 rounded-3xl border border-border bg-card p-6 shadow-card sm:p-8 dark:shadow-none";

function CardHeading() {
  return (
    <div className="flex items-start gap-4">
      <span
        aria-hidden
        className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground"
      >
        <MonitorPlay className="size-5" strokeWidth={1.75} />
      </span>
      <div className="flex flex-col gap-1">
        <h2 id="watch-page-settings-title" className="font-heading text-2xl font-bold">
          {WATCH_CARD_TITLE}
        </h2>
        <p className="text-base text-muted-foreground">{WATCH_CARD_DESCRIPTION}</p>
      </div>
    </div>
  );
}

function StatTile({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1 rounded-2xl border border-border border-t-[3px] border-t-accent p-4">
      <p className="text-sm font-medium text-muted-foreground">{label}</p>
      <p className="font-heading text-2xl font-bold tabular-nums tracking-tight text-foreground dark:text-accent">
        {value}
      </p>
    </div>
  );
}

function StatsHeading() {
  return <h3 className="text-[15px] font-semibold">Last 30 days</h3>;
}

export function WatchPageSettingsCard({ initial, watchUrl, churchEmail, usesFaithFormGiving, stats }: Props) {
  const [saved, setSaved] = useState<WatchSettings>(initial);
  const [prayerEmail, setPrayerEmail] = useState(initial.prayerEmail ?? "");
  const [retention, setRetention] = useState(initial.prayerRetentionDays);
  const [notesTemplate, setNotesTemplate] = useState(initial.notesTemplateEnabled);
  const [defaultTab, setDefaultTab] = useState<WatchDefaultTab>(initial.defaultTab);
  const [givingUrl, setGivingUrl] = useState(initial.externalGivingUrl ?? "");
  const [youtube, setYoutube] = useState(initial.streamSource === "youtube");
  const [youtubeUrl, setYoutubeUrl] = useState(initial.youtubeLiveUrl ?? "");
  const [fieldError, setFieldError] = useState<{ field: WatchSettingsField; message: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const ids = useId();

  const retentionOptions = RETENTION_OPTIONS.some((option) => option.value === retention)
    ? RETENTION_OPTIONS
    : [...RETENTION_OPTIONS, { value: retention, label: `${retention} days` }].sort((a, b) => a.value - b.value);

  function errorFor(field: WatchSettingsField) {
    return fieldError?.field === field ? fieldError.message : null;
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(watchUrl);
      toast.success("Watch page link copied. Paste it into an email, a text or your website.");
    } catch {
      toast.error("Your browser didn't allow copying. Select the link and copy it instead.");
    }
  }

  function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldError(null);
    startTransition(async () => {
      try {
        const result = await saveWatchPageSettings({
          prayerEmail,
          prayerRetentionDays: retention,
          notesTemplateEnabled: notesTemplate,
          defaultTab,
          externalGivingUrl: usesFaithFormGiving ? (saved.externalGivingUrl ?? "") : givingUrl,
          streamSource: youtube ? "youtube" : "faithform",
          youtubeLiveUrl: youtubeUrl,
        });
        if (!result.ok) {
          if (result.field) setFieldError({ field: result.field, message: result.error });
          toast.error(result.error);
          return;
        }
        const changed = FIELD_NAMES.filter(({ key }) => saved[key] !== result.settings[key]).map(
          ({ label }) => label,
        );
        setSaved(result.settings);
        setPrayerEmail(result.settings.prayerEmail ?? "");
        setGivingUrl(result.settings.externalGivingUrl ?? "");
        setYoutubeUrl(result.settings.youtubeLiveUrl ?? "");
        toast.success(
          changed.length
            ? `Watch page saved: ${listWords(changed)}. People see it the next time they open the page.`
            : "Watch page saved. Nothing had changed.",
        );
      } catch {
        toast.error("We couldn't save your watch page settings. Please try again.");
      }
    });
  }

  const prayerEmailError = errorFor("prayerEmail");
  const givingError = errorFor("externalGivingUrl");
  const youtubeError = errorFor("youtubeLiveUrl");

  return (
    <section aria-labelledby="watch-page-settings-title" className={SECTION_CLASS}>
      <CardHeading />

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${ids}-link`} className="text-[15px]">
          Watch page link
        </Label>
        {watchUrl ? (
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input id={`${ids}-link`} value={watchUrl} readOnly className="min-w-0 font-mono text-sm" />
            <div className="flex shrink-0 gap-2">
              <Button type="button" variant="outline" onClick={() => void copyLink()}>
                <Copy aria-hidden />
                Copy link
              </Button>
              <a
                href={watchUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonVariants({ variant: "ghost" })}
              >
                <ExternalLink aria-hidden />
                Open watch page
              </a>
            </div>
          </div>
        ) : (
          <p className="text-[15px] text-muted-foreground">
            Your church needs a web address before it gets a watch page.{" "}
            <Link href="/dashboard/settings" className="font-medium text-primary underline underline-offset-4 dark:text-accent">
              Set one in Settings
            </Link>
            .
          </p>
        )}
      </div>

      <div className="flex flex-col gap-3">
        <StatsHeading />
        <div className={cn("grid gap-3", stats.givenCents === null ? "sm:grid-cols-2" : "sm:grid-cols-3")}>
          <StatTile label="Prayer requests" value={stats.prayerRequests.toLocaleString("en-US")} />
          {stats.givenCents !== null && (
            <StatTile label="Given during services" value={formatCents(stats.givenCents, { whole: true })} />
          )}
          <StatTile label="People who took notes" value={stats.noteTakers.toLocaleString("en-US")} />
        </div>
      </div>

      <form onSubmit={save} className="flex flex-col gap-5 border-t border-border pt-6" noValidate>
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-email`} className="text-[15px]">
              Send prayer requests to
            </Label>
            <Input
              id={`${ids}-email`}
              type="email"
              inputMode="email"
              autoComplete="off"
              value={prayerEmail}
              onChange={(event) => setPrayerEmail(event.target.value)}
              placeholder={churchEmail ?? "prayer@yourchurch.org"}
              aria-invalid={prayerEmailError ? true : undefined}
              aria-describedby={`${ids}-email-hint`}
            />
            <p id={`${ids}-email-hint`} className={cn("text-sm", prayerEmailError ? "text-destructive" : "text-muted-foreground")}>
              {prayerEmailError ??
                (churchEmail
                  ? `Leave blank to use your church email, ${churchEmail}.`
                  : "Each request is also kept in People → Prayer.")}
            </p>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-retention`} className="text-[15px]">
              Keep prayer requests for
            </Label>
            <Select
              id={`${ids}-retention`}
              value={retention}
              onChange={(event) => setRetention(Number(event.target.value))}
              aria-describedby={`${ids}-retention-hint`}
            >
              {retentionOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
            <p id={`${ids}-retention-hint`} className="text-sm text-muted-foreground">
              After that, FaithForm deletes them for good.
            </p>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-tab`} className="text-[15px]">
              Tab people see first
            </Label>
            <Select
              id={`${ids}-tab`}
              value={defaultTab}
              onChange={(event) => setDefaultTab(event.target.value as WatchDefaultTab)}
            >
              {TAB_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
            <p className="text-sm text-muted-foreground">{TAB_HINT}</p>
          </div>

          {!usesFaithFormGiving && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${ids}-giving`} className="text-[15px]">
                Giving link
              </Label>
              <Input
                id={`${ids}-giving`}
                type="url"
                inputMode="url"
                value={givingUrl}
                onChange={(event) => setGivingUrl(event.target.value)}
                placeholder="https://"
                aria-invalid={givingError ? true : undefined}
                aria-describedby={`${ids}-giving-hint`}
              />
              <p id={`${ids}-giving-hint`} className={cn("text-sm", givingError ? "text-destructive" : "text-muted-foreground")}>
                {givingError ?? "Switch to FaithForm Giving to keep people in the service."}
              </p>
            </div>
          )}
        </div>

        <div className="flex items-start justify-between gap-4 rounded-2xl border border-border p-5">
          <div className="flex flex-col gap-1">
            <p id={`${ids}-notes-label`} className="text-[15px] font-semibold">
              Notes start with the sermon outline
            </p>
            <p id={`${ids}-notes-hint`} className="text-[15px] text-muted-foreground">
              When a sermon is linked to the service, its points are already in place for people to write under.
            </p>
          </div>
          <div className="flex min-h-11 min-w-11 shrink-0 items-center justify-center">
            <Switch
              checked={notesTemplate}
              onCheckedChange={setNotesTemplate}
              aria-labelledby={`${ids}-notes-label`}
              aria-describedby={`${ids}-notes-hint`}
            />
          </div>
        </div>

        <AdvancedSection
          title="Stream from YouTube"
          description="Only if your services already go to YouTube and you don't stream through FaithForm"
          forceOpen={Boolean(youtubeError)}
        >
          <div className="flex items-start justify-between gap-4">
            <div className="flex flex-col gap-1">
              <p id={`${ids}-youtube-label`} className="text-[15px] font-semibold">
                Stream from YouTube instead
              </p>
              <p id={`${ids}-youtube-hint`} className="text-[15px] text-muted-foreground">
                Your watch page plays your YouTube live video. Prayer, giving and notes still work.
              </p>
            </div>
            <div className="flex min-h-11 min-w-11 shrink-0 items-center justify-center">
              <Switch
                checked={youtube}
                onCheckedChange={setYoutube}
                aria-labelledby={`${ids}-youtube-label`}
                aria-describedby={`${ids}-youtube-hint`}
              />
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-youtube-url`} className="text-[15px]">
              YouTube live link
            </Label>
            <Input
              id={`${ids}-youtube-url`}
              type="url"
              inputMode="url"
              value={youtubeUrl}
              onChange={(event) => setYoutubeUrl(event.target.value)}
              placeholder="https://www.youtube.com/live/…"
              aria-invalid={youtubeError ? true : undefined}
              aria-describedby={`${ids}-youtube-url-hint`}
            />
            <p id={`${ids}-youtube-url-hint`} className={cn("text-sm", youtubeError ? "text-destructive" : "text-muted-foreground")}>
              {youtubeError ?? "Your live video's link, or your channel's link. Used only when the switch above is on."}
            </p>
          </div>
        </AdvancedSection>

        <div className="flex justify-end">
          <Button type="submit" size="lg" disabled={pending}>
            {pending ? "Saving…" : "Save watch page"}
          </Button>
        </div>
      </form>
    </section>
  );
}

/**
 * The same card while Setup loads. Words are real; the link and the counts
 * shimmer. `showGiving` decides three counts or two, as the card does.
 */
export function WatchPageSettingsCardSkeleton({ showGiving }: { showGiving: boolean }) {
  const field = (label: string, hint: string) => (
    <div className="flex flex-col gap-1.5">
      <span className="text-[15px] font-semibold leading-none">{label}</span>
      <Skeleton className="h-11 w-full rounded-[10px]" />
      <span className="text-sm text-muted-foreground">{hint}</span>
    </div>
  );

  return (
    <section className={SECTION_CLASS}>
      <CardHeading />

      <div className="flex flex-col gap-1.5">
        <span className="text-[15px] font-semibold leading-none">Watch page link</span>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Skeleton className="h-11 w-full min-w-0 rounded-[10px]" />
          <div className="flex shrink-0 gap-2">
            <Button type="button" variant="outline" disabled tabIndex={-1}>
              <Copy aria-hidden />
              Copy link
            </Button>
            <Button type="button" variant="ghost" disabled tabIndex={-1}>
              <ExternalLink aria-hidden />
              Open watch page
            </Button>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <StatsHeading />
        <div className={cn("grid gap-3", showGiving ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
          {["Prayer requests", ...(showGiving ? ["Given during services"] : []), "People who took notes"].map(
            (label) => (
              <StatTile key={label} label={label} value={<Skeleton className="my-1 h-7 w-16" />} />
            ),
          )}
        </div>
      </div>

      <div className="flex flex-col gap-5 border-t border-border pt-6">
        <div className="grid gap-5 sm:grid-cols-2">
          {field("Send prayer requests to", "Leave blank to use your church email.")}
          {field("Keep prayer requests for", "After that, FaithForm deletes them for good.")}
          <div className="flex flex-col gap-1.5">
            <span className="text-[15px] font-semibold leading-none">Tab people see first</span>
            <Skeleton className="h-11 w-full rounded-[10px]" />
            <span className="text-sm text-muted-foreground">{TAB_HINT}</span>
          </div>
        </div>
        <div className="flex items-start justify-between gap-4 rounded-2xl border border-border p-5">
          <div className="flex flex-col gap-1">
            <span className="text-[15px] font-semibold">Notes start with the sermon outline</span>
            <span className="text-[15px] text-muted-foreground">
              When a sermon is linked to the service, its points are already in place for people to write under.
            </span>
          </div>
          <Skeleton className="h-8 w-14 shrink-0 rounded-full" />
        </div>
        <div className="flex min-h-12 items-center justify-between gap-3 rounded-2xl border border-border bg-card/50 px-5 py-3">
          <span className="space-y-0.5">
            <span className="block text-[15px] font-semibold">Stream from YouTube</span>
            <span className="block text-sm text-muted-foreground">
              Only if your services already go to YouTube and you don&apos;t stream through FaithForm
            </span>
          </span>
          <ChevronDown aria-hidden className="size-5 shrink-0 text-muted-foreground" />
        </div>
        <div className="flex justify-end">
          <Button type="button" size="lg" disabled tabIndex={-1}>
            Save watch page
          </Button>
        </div>
      </div>
    </section>
  );
}
