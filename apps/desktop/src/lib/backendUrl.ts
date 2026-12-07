interface TauriWindow extends Window {
  __TAURI_INTERNALS__?: unknown;
}

let backendBaseUrl: string | null = null;
let fetchPatched = false;

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in (window as TauriWindow);
}

export function getBackendBaseUrl(): string | null {
  return backendBaseUrl;
}

export function resolveBackendUrl(url: string): string {
  if (!backendBaseUrl || !url) return url;
  if (url.startsWith("/api/")) {
    return `${backendBaseUrl}${url}`;
  }
  return url;
}

function patchWindowFetch(baseUrl: string): void {
  if (fetchPatched || typeof window === "undefined") return;
  const nativeFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (typeof input === "string" && input.startsWith("/api/")) {
      return nativeFetch(`${baseUrl}${input}`, init);
    }
    if (
      input instanceof URL &&
      input.pathname.startsWith("/api/") &&
      input.origin === window.location.origin
    ) {
      return nativeFetch(`${baseUrl}${input.pathname}${input.search}`, init);
    }
    if (input instanceof Request) {
      try {
        const parsed = new URL(input.url);
        if (parsed.pathname.startsWith("/api/") && parsed.origin === window.location.origin) {
          const rewritten = new Request(`${baseUrl}${parsed.pathname}${parsed.search}`, input);
          return nativeFetch(rewritten, init);
        }
      } catch {
        // Fall through to native fetch
      }
    }
    return nativeFetch(input, init);
  };
  fetchPatched = true;
}

/**
 * In Tauri desktop runtime, discovers the embedded `invoice-cli` HTTP server port
 * and transparently routes all relative `/api/*` requests to `http://127.0.0.1:<port>`.
 * In normal Web/Vite runtime, this is a no-op.
 */
export async function initBackendBridge(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const url = await invoke<string>("get_backend_base_url");
    if (typeof url === "string" && url.startsWith("http://127.0.0.1:")) {
      backendBaseUrl = url.replace(/\/+$/, "");
      patchWindowFetch(backendBaseUrl);
    }
  } catch {
    // Non-Tauri or backend unavailable; fall back to offline demo mode
  }
}
