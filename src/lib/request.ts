// The transport every call to the API goes through: one finite lifetime per
// request, one error shape. What travels (and how it is sealed) is api.ts's.

import type { Memo } from "./types";

export type ApiErrorParams = Record<string, string | number | boolean | null>;

interface ApiErrorPayload {
  code?: unknown;
  error?: unknown;
  params?: unknown;
  current?: unknown;
}

export class ApiError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    message: string,
    readonly params?: ApiErrorParams,
    /** Current server value supplied with VERSION_CONFLICT. */
    readonly current?: Memo,
    /** The same as it arrived, still sealed; api.ts opens it into `current`. */
    readonly sealedCurrent?: unknown
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export class AuthRequiredError extends ApiError {
  constructor(message = "Authentication required", status = 401, params?: ApiErrorParams) {
    super("AUTH_REQUIRED", status, message, params);
    this.name = "AuthRequiredError";
  }
}

/**
 * A 401 for a session that was revoked (passcode changed elsewhere, or the
 * database replaced), as opposed to one that simply expired or never existed.
 * Only a revocation clears this device's local data.
 */
export function isSessionRevoked(cause: unknown): boolean {
  return cause instanceof AuthRequiredError && cause.params?.reason === "revoked";
}

let lastAuthLossRevoked = false;

/** Whether the most recent 401 from any request was a revocation. */
export function lastAuthLossWasRevocation(): boolean {
  return lastAuthLossRevoked;
}

export const API_REQUEST_TIMEOUT_MS = 30_000;
/** Ceiling for the size-scaled lifetime of a large upload (images, imports). */
export const API_UPLOAD_TIMEOUT_MAX_MS = 180_000;

/**
 * A memo with nine photos is ~11MB of JSON; on a ~1Mbps uplink that alone
 * outlasts the base 30s, and a retry would time out the same way. Grant 1.5s
 * per 100KB of body on top of the base, capped so a dead connection still
 * fails in finite time. Uploads that report progress (XHR) are not bound by
 * this while bytes keep moving; it then covers only the wait before the first
 * progress event and the wait for the reply once the body is out.
 */
export function requestTimeoutMs(bodyChars: number): number {
  const extra = Math.ceil(Math.max(0, bodyChars) / 100_000) * 1_500;
  return Math.min(API_UPLOAD_TIMEOUT_MAX_MS, API_REQUEST_TIMEOUT_MS + extra);
}

export interface RequestOptions {
  /** Fraction (0..1) of the request body sent so far; switches the transport to XHR. */
  onUploadProgress?: (fraction: number) => void;
  /** The caller's abort (Esc stopping a send), for calls that build their own init. */
  signal?: AbortSignal;
}

interface UploadHooks {
  /** Fraction (0..1) of the body sent so far. */
  onProgress: (fraction: number) => void;
  /** The last body byte has left the browser; only the server's answer is outstanding. */
  onSent: () => void;
}

/**
 * fetch() cannot report upload progress, so bodies that want it go through
 * XMLHttpRequest and come back as a regular Response for the shared handling.
 * Network failures reject with a TypeError, as fetch does.
 */
function sendWithProgress(path: string, init: RequestInit, signal: AbortSignal, hooks: UploadHooks): Promise<Response> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
      return;
    }
    const xhr = new XMLHttpRequest();
    const abort = () => xhr.abort();
    signal.addEventListener("abort", abort, { once: true });
    xhr.open(init.method ?? "GET", path);
    xhr.responseType = "text";
    xhr.setRequestHeader("Content-Type", "application/json");
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) hooks.onProgress(Math.min(1, event.loaded / event.total));
    };
    xhr.upload.onload = () => hooks.onSent();
    xhr.onload = () => {
      if (xhr.status < 200 || xhr.status > 599) {
        reject(new TypeError("Network request failed"));
        return;
      }
      const body = xhr.status === 204 || xhr.status === 205 ? null : xhr.responseText;
      resolve(new Response(body, { status: xhr.status, statusText: xhr.statusText }));
    };
    xhr.onerror = () => reject(new TypeError("Network request failed"));
    xhr.onabort = () => reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
    xhr.onloadend = () => signal.removeEventListener("abort", abort);
    xhr.send(typeof init.body === "string" ? init.body : null);
  });
}

/**
 * Give every API call a finite lifetime while preserving an explicit caller
 * abort (used by the background sync hook). A private controller lets us
 * distinguish a network timeout from navigation/unmount cancellation.
 */
export async function request<T>(
  path: string,
  init?: RequestInit,
  options?: RequestOptions,
  read: (response: Response) => Promise<T> = (response) => response.json()
): Promise<T> {
  const controller = new AbortController();
  let timedOut = false;
  // True while an XHR upload is still sending its body: a timeout then means
  // the connection stalled, not that the server was slow to answer.
  let uploading = false;
  let timeout: ReturnType<typeof globalThis.setTimeout> | undefined;
  const arm = (ms: number) => {
    globalThis.clearTimeout(timeout);
    timeout = globalThis.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, ms);
  };
  const lifetime = requestTimeoutMs(typeof init?.body === "string" ? init.body.length : 0);
  arm(lifetime);
  const callerSignal = init?.signal ?? options?.signal;
  const abortFromCaller = () => controller.abort(callerSignal?.reason);
  if (callerSignal?.aborted) abortFromCaller();
  else callerSignal?.addEventListener("abort", abortFromCaller, { once: true });

  try {
    let response: Response;
    try {
      const onUploadProgress = options?.onUploadProgress;
      if (init && onUploadProgress && typeof init.body === "string" && typeof XMLHttpRequest !== "undefined") {
        uploading = true;
        const sent = () => {
          uploading = false;
          arm(lifetime);
        };
        response = await sendWithProgress(path, init, controller.signal, {
          // A body that keeps moving is never cut off at a fixed lifetime: each
          // progress event restarts the base window, so only a stalled upload
          // times out. Once the body is out, the size-scaled lifetime bounds
          // the wait for the server's answer.
          onProgress: (fraction) => {
            if (fraction >= 1) {
              if (uploading) sent();
            } else if (uploading) arm(API_REQUEST_TIMEOUT_MS);
            onUploadProgress(fraction);
          },
          onSent: () => {
            if (uploading) sent();
          }
        });
      } else {
        response = await fetch(path, {
          credentials: "same-origin",
          cache: "no-store",
          headers: init?.body ? { "Content-Type": "application/json" } : undefined,
          ...init,
          signal: controller.signal
        });
      }
    } catch (cause) {
      // Offline, DNS, or a dropped connection: fetch rejects with a bare
      // TypeError whose text differs per browser ("Failed to fetch", "Load
      // failed"), which is no message to show anyone.
      if (!timedOut && !callerSignal?.aborted && cause instanceof TypeError) {
        throw new ApiError("NETWORK_ERROR", 0, "The server could not be reached. Check your connection and try again.");
      }
      throw cause;
    }
    if (!response.ok) {
      let code = "REQUEST_FAILED";
      let message = `Request failed (${response.status})`;
      let params: ApiErrorParams | undefined;
      let sealedCurrent: unknown;
      try {
        const data = (await response.json()) as ApiErrorPayload;
        if (typeof data.code === "string" && data.code) code = data.code;
        if (typeof data.error === "string" && data.error) message = data.error;
        if (data.params && typeof data.params === "object" && !Array.isArray(data.params)) {
          params = data.params as ApiErrorParams;
        }
        if (data.current && typeof data.current === "object") sealedCurrent = data.current;
      } catch {
        if (timedOut) throw new ApiError("REQUEST_TIMEOUT", 408, "The server took too long to respond. Try again.");
        // Keep the status-based fallback for non-JSON error responses.
      }
      if (response.status === 401 && code === "AUTH_REQUIRED") {
        const authError = new AuthRequiredError(message, response.status, params);
        lastAuthLossRevoked = isSessionRevoked(authError);
        throw authError;
      }
      throw new ApiError(code, response.status, message, params, undefined, sealedCurrent);
    }
    return await read(response);
  } catch (cause) {
    if (timedOut && uploading) {
      throw new ApiError("NETWORK_ERROR", 0, "The upload stopped making progress. Check your connection and try again.");
    }
    if (timedOut) {
      throw new ApiError("REQUEST_TIMEOUT", 408, "The server took too long to respond. Try again.");
    }
    throw cause;
  } finally {
    globalThis.clearTimeout(timeout);
    callerSignal?.removeEventListener("abort", abortFromCaller);
  }
}
