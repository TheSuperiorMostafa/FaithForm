/**
 * Shared rules for the "Add a picture" menu (Your computer, Google Drive,
 * Dropbox) that opens for every image upload in the dashboard. Pure functions
 * so the browser picker and the tests agree on what counts as a picture.
 */

export type CloudPickConfig = {
  /** OAuth client ID, also used to find the Google Cloud project number. */
  googleClientId: string | null;
  /** Browser API key with the Google Picker API enabled. */
  googlePickerApiKey: string | null;
  /** Dropbox app key for the Dropbox Chooser. */
  dropboxAppKey: string | null;
};

const EXTENSION_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  heic: "image/heic",
  heif: "image/heif",
  svg: "image/svg+xml",
  avif: "image/avif",
};

/** Largest picture the menu brings in from Drive or Dropbox. */
export const MAX_CLOUD_PICTURE_BYTES = 25 * 1024 * 1024;

function acceptTokens(accept: string): string[] {
  return accept
    .split(",")
    .map((token) => token.trim().toLowerCase())
    .filter(Boolean);
}

/** True when a file input takes pictures (and nothing but pictures). */
export function acceptsOnlyImages(accept: string | null | undefined): boolean {
  const tokens = acceptTokens(accept ?? "");
  if (tokens.length === 0) return false;
  return tokens.every(
    (token) =>
      token.startsWith("image/") ||
      (token.startsWith(".") && EXTENSION_TYPES[token.slice(1)] !== undefined),
  );
}

/** The picture type for a file name, from its extension. */
export function imageTypeForName(name: string): string | null {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  return EXTENSION_TYPES[ext] ?? null;
}

/** True when a picked file is one the input says it takes. */
export function fileMatchesAccept(
  file: { name: string; type: string },
  accept: string | null | undefined,
): boolean {
  const tokens = acceptTokens(accept ?? "");
  if (tokens.length === 0) return true;
  const type = (file.type || imageTypeForName(file.name) || "").toLowerCase();
  const name = file.name.toLowerCase();
  return tokens.some((token) => {
    if (token.startsWith(".")) return name.endsWith(token);
    if (token.endsWith("/*")) return type.startsWith(token.slice(0, -1));
    if (token === "image/jpg") return type === "image/jpeg";
    return type === token;
  });
}

/** MIME types for the Google Drive view, so it only lists usable pictures. */
export function driveMimeTypes(accept: string | null | undefined): string | null {
  const tokens = acceptTokens(accept ?? "");
  if (tokens.length === 0 || tokens.some((token) => token === "image/*")) return null;
  const types = new Set<string>();
  for (const token of tokens) {
    if (token.startsWith(".")) {
      const type = EXTENSION_TYPES[token.slice(1)];
      if (type) types.add(type);
    } else if (token === "image/jpg") {
      types.add("image/jpeg");
    } else if (token.startsWith("image/")) {
      types.add(token);
    }
  }
  return types.size > 0 ? [...types].join(",") : null;
}

/** File extensions for the Dropbox Chooser, so it only offers usable pictures. */
export function dropboxExtensions(accept: string | null | undefined): string[] {
  const tokens = acceptTokens(accept ?? "");
  if (tokens.length === 0 || tokens.some((token) => token === "image/*")) return ["images"];
  const extensions = new Set<string>();
  for (const token of tokens) {
    if (token.startsWith(".")) {
      extensions.add(token);
      continue;
    }
    const wanted = token === "image/jpg" ? "image/jpeg" : token;
    for (const [ext, type] of Object.entries(EXTENSION_TYPES)) {
      if (type === wanted) extensions.add(`.${ext}`);
    }
  }
  return extensions.size > 0 ? [...extensions] : ["images"];
}

/**
 * Google OAuth client IDs start with the Cloud project number, which the
 * Picker needs as its app ID so the drive.file grant covers the chosen file.
 */
export function googleProjectNumber(clientId: string): string | null {
  const match = /^(\d+)-/.exec(clientId.trim());
  return match ? match[1] : null;
}

export function googleDriveReady(config: CloudPickConfig): boolean {
  return Boolean(
    config.googleClientId &&
      config.googlePickerApiKey &&
      googleProjectNumber(config.googleClientId),
  );
}

export function dropboxReady(config: CloudPickConfig): boolean {
  return Boolean(config.dropboxAppKey);
}

/** Read on the server and handed to the browser menu; none of these are secrets. */
export function cloudPickConfigFromEnv(
  env: Record<string, string | undefined> = process.env,
): CloudPickConfig {
  const clean = (value: string | undefined) => value?.trim() || null;
  return {
    googleClientId: clean(env.GOOGLE_CLIENT_ID),
    googlePickerApiKey: clean(env.GOOGLE_PICKER_API_KEY),
    dropboxAppKey: clean(env.DROPBOX_APP_KEY),
  };
}
