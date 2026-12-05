// The Content-Security-Policy of the web UI's HTML pages (the app shell and the rail).
//
// Chat apps and local-app thumbnails are sandboxed `srcdoc` iframes, and an about:srcdoc document inherits its
// parent's policy on top of its own (HTML "policy container" inheritance). So every source an app frame's own
// policy grants (shared/app-frame/csp.ts: inline and eval'd script, wasm, the package CDNs, an MCP app's https
// and loopback domains) must also be granted here, or every chat app breaks. Known open risk: script-src cannot
// be narrowed to 'self' until app frames load from a URL of their own instead of srcdoc.

const LOOPBACK = "http://localhost:* http://127.0.0.1:*";

const DIRECTIVES: readonly string[] = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob: https: ${LOOPBACK}`,
  `style-src 'self' 'unsafe-inline' https: ${LOOPBACK}`,
  `font-src 'self' data: https: ${LOOPBACK}`,
  "img-src 'self' data: blob: https: http:",
  `media-src 'self' data: blob: https: ${LOOPBACK}`,
  `connect-src 'self' https: wss: ws: ${LOOPBACK}`,
  "worker-src 'self' blob:",
  "frame-src 'self' blob: https: http:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
];

export const APP_SHELL_CSP = DIRECTIVES.join("; ");

/** What `OMB_CSP=off` leaves: no page of the app may be framed, which the app never relies on. */
export const FRAMING_ONLY_CSP = "frame-ancestors 'none'";

/**
 * `OMB_CSP` (environment, read at startup): unset or blank keeps {@link APP_SHELL_CSP}; `off` sends only
 * {@link FRAMING_ONLY_CSP}; anything else replaces the whole policy verbatim. A value a header cannot carry
 * (a control character or a non-Latin-1 one) is ignored for the default, so a typo cannot take every page down.
 */
export function appShellCsp(env: Readonly<Record<string, string | undefined>> = process.env): string {
  const raw = env.OMB_CSP?.trim();
  if (!raw) return APP_SHELL_CSP;
  if (raw.toLowerCase() === "off") return FRAMING_ONLY_CSP;
  if (!fitsHeader(raw)) {
    console.warn("OMB_CSP holds a character a header cannot carry; using the default Content-Security-Policy");
    return APP_SHELL_CSP;
  }
  return raw;
}

function fitsHeader(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f || code > 0xff) return false;
  }
  return true;
}
