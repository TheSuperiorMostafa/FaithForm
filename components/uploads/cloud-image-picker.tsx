"use client";

import * as React from "react";
import { ArrowRight, CircleAlert, Loader2, Lock, Monitor, Smartphone } from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  MAX_CLOUD_PICTURE_BYTES,
  acceptsOnlyImages,
  driveMimeTypes,
  dropboxExtensions,
  dropboxReady,
  fileMatchesAccept,
  googleDriveReady,
  googleProjectNumber,
  imageTypeForName,
  type CloudPickConfig,
} from "@/lib/uploads/cloud-pick";
import { cn } from "@/lib/utils";

/*
 * One "Add a picture" menu for every image upload in the dashboard.
 *
 * The upload fields keep their own <input type="file">. This listens for the
 * browser opening one of those inputs (a label, a button calling .click(), or
 * the input itself) and offers Your computer, Google Drive or Dropbox first.
 * A picture from Drive or Dropbox is put into that same input and a change
 * event is fired, so each field's existing checks, cropping and upload run
 * exactly as they do for a picture from the computer.
 *
 * An input opts out with data-direct-upload. Inputs that take anything but
 * pictures are left alone.
 */

type Provider = "google" | "dropbox";

const DIALOG_ID = "cloud-image-picker";
const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";

type GoogleToken = { value: string; expiresAt: number };

type PickerDoc = { id: string; name?: string; mimeType?: string; sizeBytes?: number | string };
type PickerResult = { action: string; docs?: PickerDoc[] };
type PickerBuilder = {
  addView(view: unknown): PickerBuilder;
  setOAuthToken(token: string): PickerBuilder;
  setDeveloperKey(key: string): PickerBuilder;
  setAppId(id: string): PickerBuilder;
  setOrigin(origin: string): PickerBuilder;
  setTitle(title: string): PickerBuilder;
  enableFeature(feature: unknown): PickerBuilder;
  setCallback(callback: (result: PickerResult) => void): PickerBuilder;
  build(): { setVisible(visible: boolean): void; dispose(): void };
};
type GooglePickerApi = {
  PickerBuilder: new () => PickerBuilder;
  DocsView: new (viewId: unknown) => {
    setMimeTypes(types: string): unknown;
    setIncludeFolders(include: boolean): unknown;
    setSelectFolderEnabled(enabled: boolean): unknown;
  };
  ViewId: { DOCS_IMAGES: unknown };
  Feature: { MULTISELECT_ENABLED: unknown; NAV_HIDDEN: unknown };
  Action: { PICKED: string; CANCEL: string };
};
type TokenClient = {
  callback: (response: { access_token?: string; expires_in?: number; error?: string }) => void;
  error_callback?: (error: { type?: string }) => void;
  requestAccessToken(options?: { prompt?: string }): void;
};
type DropboxFile = { link: string; name: string; bytes?: number };

declare global {
  interface Window {
    gapi?: { load(name: string, callback: () => void): void };
    google?: {
      picker?: GooglePickerApi;
      accounts?: {
        oauth2?: {
          initTokenClient(config: {
            client_id: string;
            scope: string;
            callback: TokenClient["callback"];
            error_callback?: TokenClient["error_callback"];
          }): TokenClient;
        };
      };
    };
    Dropbox?: {
      choose(options: {
        linkType: "direct" | "preview";
        multiselect: boolean;
        extensions?: string[];
        folderselect?: boolean;
        success(files: DropboxFile[]): void;
        cancel?(): void;
      }): void;
    };
  }
}

const scriptLoads = new Map<string, Promise<void>>();

function loadScript(src: string, attrs: Record<string, string> = {}): Promise<void> {
  const existing = scriptLoads.get(src);
  if (existing) return existing;
  const promise = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    for (const [name, value] of Object.entries(attrs)) script.setAttribute(name, value);
    script.onload = () => resolve();
    script.onerror = () => {
      scriptLoads.delete(src);
      script.remove();
      reject(new Error(`Could not load ${src}`));
    };
    document.head.appendChild(script);
  });
  scriptLoads.set(src, promise);
  return promise;
}

async function loadGoogle(): Promise<void> {
  await Promise.all([
    loadScript("https://accounts.google.com/gsi/client"),
    loadScript("https://apis.google.com/js/api.js").then(
      () =>
        new Promise<void>((resolve) => {
          if (window.google?.picker) return resolve();
          window.gapi!.load("picker", () => resolve());
        }),
    ),
  ]);
}

function loadDropbox(appKey: string): Promise<void> {
  return loadScript("https://www.dropbox.com/static/api/2/dropins.js", {
    id: "dropboxjs",
    "data-app-key": appKey,
  });
}

function isTouchDevice() {
  return typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;
}

class PickProblem extends Error {}

export function CloudImagePicker({ config }: { config: CloudPickConfig }) {
  const driveOn = googleDriveReady(config);
  const dropboxOn = dropboxReady(config);
  const enabled = driveOn || dropboxOn;

  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState<Provider | null>(null);
  const [problem, setProblem] = React.useState<string | null>(null);
  const [ready, setReady] = React.useState<Record<Provider, boolean>>({ google: false, dropbox: false });
  const [deviceLabel, setDeviceLabel] = React.useState("Your computer");

  const targetRef = React.useRef<HTMLInputElement | null>(null);
  const bypassRef = React.useRef<HTMLInputElement | null>(null);
  const hostRef = React.useRef<HTMLDialogElement | null>(null);
  const tokenRef = React.useRef<GoogleToken | null>(null);
  const tokenClientRef = React.useRef<TokenClient | null>(null);

  // Catch the browser opening an image input before its file window appears.
  React.useEffect(() => {
    if (!enabled) return;
    const onClick = (event: MouseEvent) => {
      const input = event.target;
      if (!(input instanceof HTMLInputElement) || input.type !== "file") return;
      if (bypassRef.current === input) {
        bypassRef.current = null;
        return;
      }
      if (input.disabled || input.hasAttribute("data-direct-upload")) return;
      if (!acceptsOnlyImages(input.getAttribute("accept"))) return;
      event.preventDefault();
      targetRef.current = input;
      setProblem(null);
      setDeviceLabel(isTouchDevice() ? "This phone or tablet" : "Your computer");
      setOpen(true);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [enabled]);

  // Get Google and Dropbox ready while the menu is open, so their windows can
  // open straight from the click (browsers block pop-ups that come later).
  React.useEffect(() => {
    if (!open) return;
    if (driveOn && !ready.google) {
      loadGoogle()
        .then(() => {
          const oauth2 = window.google?.accounts?.oauth2;
          if (oauth2 && !tokenClientRef.current) {
            tokenClientRef.current = oauth2.initTokenClient({
              client_id: config.googleClientId!,
              scope: DRIVE_SCOPE,
              callback: () => {},
            });
          }
          setReady((current) => ({ ...current, google: true }));
        })
        .catch(() => undefined);
    }
    if (dropboxOn && !ready.dropbox) {
      loadDropbox(config.dropboxAppKey!)
        .then(() => setReady((current) => ({ ...current, dropbox: true })))
        .catch(() => undefined);
    }
  }, [open, driveOn, dropboxOn, ready.google, ready.dropbox, config.googleClientId, config.dropboxAppKey]);

  function closeMenu() {
    setOpen(false);
    setBusy(null);
  }

  function chooseFromDevice() {
    const input = targetRef.current;
    if (!input || !input.isConnected) return closeMenu();
    // Close the menu first so the field (which may sit in another dialog) is
    // usable again, then open the browser's own file window for it.
    (document.getElementById(DIALOG_ID) as HTMLDialogElement | null)?.close();
    closeMenu();
    bypassRef.current = input;
    input.click();
  }

  function deliver(files: File[]) {
    const input = targetRef.current;
    if (!input || !input.isConnected) {
      throw new PickProblem("That upload closed before the picture arrived. Open it and try again.");
    }
    const accept = input.getAttribute("accept");
    const usable = files.filter((file) => fileMatchesAccept(file, accept));
    if (usable.length === 0) {
      throw new PickProblem("That file isn’t a picture this field can use. Choose a JPG, PNG or WebP picture.");
    }
    const transfer = new DataTransfer();
    for (const file of input.multiple ? usable : usable.slice(0, 1)) transfer.items.add(file);
    (document.getElementById(DIALOG_ID) as HTMLDialogElement | null)?.close();
    closeMenu();
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  async function toFile(response: Response, name: string, fallbackType: string | null) {
    if (!response.ok) throw new Error(`download failed ${response.status}`);
    const blob = await response.blob();
    if (blob.size > MAX_CLOUD_PICTURE_BYTES) {
      throw new PickProblem("That picture is over 25 MB. Choose a smaller one.");
    }
    const type = blob.type && blob.type !== "application/octet-stream" ? blob.type : fallbackType ?? imageTypeForName(name) ?? "";
    return new File([blob], name, { type });
  }

  function failWith(error: unknown, provider: Provider) {
    setBusy(null);
    const where = provider === "google" ? "Google Drive" : "Dropbox";
    setProblem(
      error instanceof PickProblem
        ? error.message
        : `The picture didn’t come through from ${where}. Try again, or save it to ${deviceLabel.toLowerCase()} and choose it from there.`,
    );
  }

  // ---- Dropbox ----------------------------------------------------------

  function chooseFromDropbox() {
    const input = targetRef.current;
    if (!window.Dropbox || !input) return;
    setProblem(null);
    window.Dropbox.choose({
      linkType: "direct",
      multiselect: input.multiple,
      folderselect: false,
      extensions: dropboxExtensions(input.getAttribute("accept")),
      success: (picked) => {
        setBusy("dropbox");
        void (async () => {
          try {
            const tooBig = picked.find((file) => (file.bytes ?? 0) > MAX_CLOUD_PICTURE_BYTES);
            if (tooBig) throw new PickProblem("That picture is over 25 MB. Choose a smaller one.");
            const files = await Promise.all(
              picked.map(async (file) => toFile(await fetch(file.link), file.name, null)),
            );
            deliver(files);
          } catch (error) {
            failWith(error, "dropbox");
          }
        })();
      },
    });
  }

  // ---- Google Drive -----------------------------------------------------

  function chooseFromDrive() {
    const client = tokenClientRef.current;
    if (!client) return;
    setProblem(null);
    const token = tokenRef.current;
    if (token && token.expiresAt > Date.now() + 60_000) {
      openDrivePicker(token.value);
      return;
    }
    setBusy("google");
    client.callback = (response) => {
      if (!response.access_token) {
        setBusy(null);
        if (response.error && response.error !== "access_denied") {
          setProblem("Google didn’t let FaithForm open your Drive. Try again.");
        }
        return;
      }
      tokenRef.current = {
        value: response.access_token,
        expiresAt: Date.now() + (response.expires_in ?? 3600) * 1000,
      };
      openDrivePicker(response.access_token);
    };
    client.error_callback = () => setBusy(null);
    client.requestAccessToken({ prompt: token ? "" : undefined });
  }

  function openDrivePicker(accessToken: string) {
    const pickerApi = window.google?.picker;
    const host = hostRef.current;
    const input = targetRef.current;
    if (!pickerApi || !host || !input) return setBusy(null);
    setBusy("google");

    const view = new pickerApi.DocsView(pickerApi.ViewId.DOCS_IMAGES);
    const mimeTypes = driveMimeTypes(input.getAttribute("accept"));
    if (mimeTypes) view.setMimeTypes(mimeTypes);
    view.setIncludeFolders(true);
    view.setSelectFolderEnabled(false);

    let builder = new pickerApi.PickerBuilder()
      .addView(view)
      .setOAuthToken(accessToken)
      .setDeveloperKey(config.googlePickerApiKey!)
      .setAppId(googleProjectNumber(config.googleClientId!)!)
      .setOrigin(window.location.origin)
      .setTitle("Choose a picture")
      .enableFeature(pickerApi.Feature.NAV_HIDDEN);
    if (input.multiple) builder = builder.enableFeature(pickerApi.Feature.MULTISELECT_ENABLED);

    // The Picker draws itself on <body>. While a FaithForm dialog is open the
    // rest of the page can't be clicked, so give the Picker its own dialog on
    // top and draw it inside that.
    if (!host.open) host.showModal();
    const body = document.body;
    const append = body.appendChild;
    const insertBefore = body.insertBefore;
    const moveIn = (node: Node) =>
      node instanceof HTMLElement && node.classList.contains("picker") ? host : body;
    body.appendChild = function <T extends Node>(node: T): T {
      return append.call(moveIn(node), node) as T;
    };
    body.insertBefore = function <T extends Node>(node: T, child: Node | null): T {
      const parent = moveIn(node);
      return insertBefore.call(parent, node, parent === body ? child : null) as T;
    };

    let picker: ReturnType<PickerBuilder["build"]> | null = null;
    const finish = () => {
      picker?.dispose();
      host.close();
    };
    try {
      picker = builder
        .setCallback((result) => {
          if (result.action === pickerApi.Action.CANCEL) {
            finish();
            setBusy(null);
            return;
          }
          if (result.action !== pickerApi.Action.PICKED) return;
          finish();
          const docs = result.docs ?? [];
          void (async () => {
            try {
              if (docs.some((doc) => Number(doc.sizeBytes ?? 0) > MAX_CLOUD_PICTURE_BYTES)) {
                throw new PickProblem("That picture is over 25 MB. Choose a smaller one.");
              }
              const files = await Promise.all(
                docs.map(async (doc) =>
                  toFile(
                    await fetch(
                      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(doc.id)}?alt=media`,
                      { headers: { Authorization: `Bearer ${accessToken}` } },
                    ),
                    doc.name ?? "picture",
                    doc.mimeType ?? null,
                  ),
                ),
              );
              deliver(files);
            } catch (error) {
              failWith(error, "google");
            }
          })();
        })
        .build();
      picker.setVisible(true);
    } catch (error) {
      finish();
      failWith(error, "google");
    } finally {
      body.appendChild = append;
      body.insertBefore = insertBefore;
    }
  }

  if (!enabled) return null;

  const onTouch = deviceLabel !== "Your computer";
  const DeviceIcon = onTouch ? Smartphone : Monitor;
  const options: {
    key: "device" | Provider;
    label: string;
    hint: string;
    icon: React.ReactNode;
    onClick: () => void;
    show: boolean;
    preparing: boolean;
  }[] = [
    {
      key: "device",
      label: deviceLabel,
      hint: onTouch ? "Photos and files on this device" : "Pictures saved on this computer",
      icon: <DeviceIcon className="size-6" strokeWidth={1.75} />,
      onClick: chooseFromDevice,
      show: true,
      preparing: false,
    },
    {
      key: "google",
      label: "Google Drive",
      hint: "Pictures saved in your Google Drive",
      icon: <GoogleDriveMark />,
      onClick: chooseFromDrive,
      show: driveOn,
      preparing: !ready.google,
    },
    {
      key: "dropbox",
      label: "Dropbox",
      hint: "Pictures saved in your Dropbox",
      icon: <DropboxMark />,
      onClick: chooseFromDropbox,
      show: dropboxOn,
      preparing: !ready.dropbox,
    },
  ];

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) closeMenu();
          else setOpen(true);
        }}
      >
        <DialogContent id={DIALOG_ID} className="max-w-md">
          <DialogHeader className="pr-16">
            <DialogTitle>Add a picture</DialogTitle>
            <DialogDescription className="text-[15px]">Choose where your picture is saved.</DialogDescription>
          </DialogHeader>
          <div className="flex min-h-0 flex-auto flex-col gap-3 overflow-y-auto px-6 py-5">
            <ul className="flex flex-col gap-2.5">
              {options
                .filter((option) => option.show)
                .map((option) => {
                  const working = busy === option.key;
                  const waiting = working || option.preparing;
                  const brand = option.key !== "device";
                  return (
                    <li key={option.key}>
                      <button
                        type="button"
                        onClick={option.onClick}
                        disabled={busy !== null || option.preparing}
                        aria-busy={waiting || undefined}
                        className={cn(
                          "group flex min-h-[72px] w-full items-center gap-4 rounded-2xl border border-border bg-card p-3 pr-4 text-left shadow-sm transition-all duration-200",
                          "hover:-translate-y-0.5 hover:border-accent/60 hover:shadow-card-hover",
                          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card",
                          "disabled:pointer-events-none motion-reduce:transition-none motion-reduce:hover:translate-y-0",
                          busy !== null && !working && "opacity-50",
                          working && "border-accent/60",
                        )}
                      >
                        <span
                          aria-hidden
                          className={cn(
                            "flex size-12 shrink-0 items-center justify-center rounded-xl transition-colors",
                            brand
                              ? "bg-white ring-1 ring-black/5 dark:ring-white/10"
                              : "bg-primary/[0.06] text-primary group-hover:bg-accent/15 dark:bg-accent/15 dark:text-accent",
                          )}
                        >
                          {option.icon}
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="font-heading text-base font-bold leading-snug text-foreground">
                            {option.label}
                          </span>
                          <span className="text-[15px] leading-snug text-muted-foreground">
                            {working ? "Getting your picture…" : option.preparing ? "Getting ready…" : option.hint}
                          </span>
                        </span>
                        {waiting ? (
                          <Loader2
                            aria-hidden
                            className="size-5 shrink-0 text-muted-foreground motion-safe:animate-spin"
                          />
                        ) : (
                          <ArrowRight
                            aria-hidden
                            className="size-5 shrink-0 text-muted-foreground transition-transform duration-200 group-hover:translate-x-1 group-hover:text-accent motion-reduce:transition-none"
                          />
                        )}
                      </button>
                    </li>
                  );
                })}
            </ul>
            {problem ? (
              <p
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-3 text-[15px] leading-snug text-destructive"
              >
                <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                {problem}
              </p>
            ) : null}
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Lock className="size-3.5 shrink-0" aria-hidden />
              FaithForm only sees the picture you choose.
            </p>
          </div>
        </DialogContent>
      </Dialog>
      {/* Google's Picker is drawn inside this so it sits above any open dialog. */}
      <dialog
        ref={hostRef}
        aria-label="Google Drive"
        className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none overflow-visible border-0 bg-transparent p-0 backdrop:bg-black/45 dark:backdrop:bg-black/70"
        onCancel={() => setBusy(null)}
      />
    </>
  );
}

function GoogleDriveMark() {
  return (
    <svg viewBox="0 0 87.3 78" className="size-7">
      <path d="m6.6 66.85 3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3l13.75-23.8h-27.5c0 1.55.4 3.1 1.2 4.5z" fill="#0066da" />
      <path d="m43.65 25-13.75-23.8c-1.35.8-2.5 1.9-3.3 3.3l-25.4 44a9.06 9.06 0 0 0 -1.2 4.5h27.5z" fill="#00ac47" />
      <path d="m73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75 7.65-13.25c.8-1.4 1.2-2.95 1.2-4.5h-27.502l5.852 11.5z" fill="#ea4335" />
      <path d="m43.65 25 13.75-23.8c-1.35-.8-2.9-1.2-4.5-1.2h-18.5c-1.6 0-3.15.45-4.5 1.2z" fill="#00832d" />
      <path d="m59.8 53h-32.3l-13.75 23.8c1.35.8 2.9 1.2 4.5 1.2h50.8c1.6 0 3.15-.45 4.5-1.2z" fill="#2684fc" />
      <path d="m73.4 26.5-12.7-22c-.8-1.4-1.95-2.5-3.3-3.3l-13.75 23.8 16.15 28h27.45c0-1.55-.4-3.1-1.2-4.5z" fill="#ffba00" />
    </svg>
  );
}

function DropboxMark() {
  return (
    <svg viewBox="0 0 24 24" className="size-7">
      <path
        fill="#0061ff"
        d="M12 6.134 6.069 9.797 2 6.54l5.883-3.843L12 6.134zM2 13.054l5.883 3.843L12 13.459 6.069 9.797 2 13.054zm10 .405 4.116 3.439L22 13.054l-4.069-3.257L12 13.459zm10-6.919-5.884-3.843L12 6.134l5.931 3.663L22 6.54zm-9.989 7.66-4.129 3.426-1.767-1.153v1.291l5.896 3.539 5.897-3.539v-1.291l-1.769 1.153-4.128-3.426z"
      />
    </svg>
  );
}
