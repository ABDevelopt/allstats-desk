import dns from "node:dns";
import ipaddr from "ipaddr.js";
import { Agent, fetch as undiciFetch } from "undici";
import { isSafeBpsHttpsUrl } from "./url";

export const DEFAULT_SAFE_FETCH_TIMEOUT_MS = 30_000;
export const DEFAULT_SAFE_FETCH_MAX_REDIRECTS = 3;
export const DEFAULT_SAFE_FETCH_MAX_BYTES = 25 * 1024 * 1024;
export const PDF_MAGIC_BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]); // %PDF-

export type SafeFetchErrorCode =
  | "INVALID_URL"
  | "SSRF_BLOCKED"
  | "REDIRECT_BLOCKED"
  | "TOO_MANY_REDIRECTS"
  | "TIMEOUT"
  | "PAYLOAD_TOO_LARGE"
  | "INVALID_PDF"
  | "UPSTREAM_ERROR";

export class SafeFetchError extends Error {
  readonly code: SafeFetchErrorCode;
  readonly status?: number;

  constructor(code: SafeFetchErrorCode, message: string, status?: number) {
    super(message);
    this.name = "SafeFetchError";
    this.code = code;
    this.status = status;
  }
}

function isAllowedTrustedUpstreamIp(parsed: ipaddr.IPv4 | ipaddr.IPv6): boolean {
  const raw = process.env.BPS_TRUSTED_UPSTREAM_CIDRS?.trim();
  if (!raw) return false;
  const effective =
    parsed.kind() === "ipv6" && (parsed as ipaddr.IPv6).isIPv4MappedAddress()
      ? (parsed as ipaddr.IPv6).toIPv4Address()
      : parsed;

  for (const token of raw.split(",")) {
    const cidr = token.trim();
    if (!cidr) continue;
    try {
      const range = ipaddr.parseCIDR(cidr);
      if (effective.kind() === range[0].kind() && effective.match(range)) {
        return true;
      }
    } catch {
      // Ignore malformed CIDR entries rather than weakening validation
    }
  }
  return false;
}

/**
 * Validates that an IP address (IPv4 or IPv6, including IPv4-mapped IPv6)
 * belongs strictly to the public global `unicast` range (or an explicitly
 * operator-configured `BPS_TRUSTED_UPSTREAM_CIDRS` intranet CIDR for BPS split-horizon DNS).
 */
export function isPublicUnicastIp(ip: string): boolean {
  if (typeof ip !== "string") return false;
  const trimmed = ip.trim();
  if (!trimmed || trimmed.includes("%")) return false;
  if (!ipaddr.isValid(trimmed)) return false;

  try {
    const parsed = ipaddr.parse(trimmed);
    if (parsed.kind() === "ipv6") {
      const ipv6 = parsed as ipaddr.IPv6;
      if (ipv6.isIPv4MappedAddress()) {
        const v4 = ipv6.toIPv4Address();
        return v4.range() === "unicast" || isAllowedTrustedUpstreamIp(v4);
      }
    }
    return parsed.range() === "unicast" || isAllowedTrustedUpstreamIp(parsed);
  } catch {
    return false;
  }
}

type LookupCallback = (
  err: NodeJS.ErrnoException | null,
  address: string | dns.LookupAddress[],
  family?: number,
) => void;

/**
 * Zero-TOCTOU DNS lookup wrapper for `undici` Agent.
 * Validates EVERY resolved IP at socket connect time before TCP connection is established.
 */
export function safeDnsLookup(
  hostname: string,
  options: dns.LookupOptions | LookupCallback,
  callback?: LookupCallback,
): void {
  const opts: dns.LookupOptions =
    typeof options === "function" ? {} : (options ?? {});
  const cb: LookupCallback | undefined =
    typeof options === "function" ? options : callback;

  if (!cb) return;

  dns.lookup(hostname, { ...opts, all: true }, (err, addresses) => {
    if (err) {
      cb(err, "");
      return;
    }

    if (!Array.isArray(addresses) || addresses.length === 0) {
      const noAddrErr = new SafeFetchError(
        "SSRF_BLOCKED",
        `DNS resolution returned no addresses for ${hostname}.`,
      ) as unknown as NodeJS.ErrnoException;
      cb(noAddrErr, "");
      return;
    }

    for (const entry of addresses) {
      if (!isPublicUnicastIp(entry.address)) {
        const blockedErr = new SafeFetchError(
          "SSRF_BLOCKED",
          `Blocked non-public IP address resolved for ${hostname}.`,
        ) as unknown as NodeJS.ErrnoException;
        cb(blockedErr, "");
        return;
      }
    }

    if (opts.all) {
      cb(null, addresses);
      return;
    }

    cb(null, addresses[0].address, addresses[0].family);
  });
}

let sharedAgent: Agent | null = null;

function getSafeUndiciAgent(): Agent {
  if (!sharedAgent) {
    sharedAgent = new Agent({
      connect: {
        lookup: safeDnsLookup as never,
      },
      connectTimeout: 15_000,
      headersTimeout: 30_000,
      bodyTimeout: 65_000,
    });
  }
  return sharedAgent;
}

/**
 * Checks whether the first 5 bytes equal the `%PDF-` magic header.
 */
export function hasPdfMagicBytes(chunk: Uint8Array): boolean {
  if (chunk.byteLength < PDF_MAGIC_BYTES.byteLength) return false;
  for (let i = 0; i < PDF_MAGIC_BYTES.byteLength; i += 1) {
    if (chunk[i] !== PDF_MAGIC_BYTES[i]) return false;
  }
  return true;
}

/**
 * Asserts that a buffer/chunk starts with the `%PDF-` magic header.
 * Throws `SafeFetchError("INVALID_PDF")` otherwise.
 */
export function assertPdfMagicBytes(chunk: Uint8Array): void {
  if (!hasPdfMagicBytes(chunk)) {
    throw new SafeFetchError(
      "INVALID_PDF",
      "Berkas tidak memiliki header PDF yang valid (%PDF-).",
    );
  }
}

/**
 * Creates a TransformStream that enforces a hard maximum byte limit while streaming.
 * Errors the stream with `SafeFetchError("PAYLOAD_TOO_LARGE")` as soon as `maxBytes` is exceeded.
 */
export function createByteLimitStream(
  maxBytes: number = DEFAULT_SAFE_FETCH_MAX_BYTES,
): TransformStream<Uint8Array, Uint8Array> {
  let totalBytes = 0;

  return new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      totalBytes += chunk.byteLength;
      if (totalBytes > maxBytes) {
        controller.error(
          new SafeFetchError(
            "PAYLOAD_TOO_LARGE",
            `Ukuran respons melebihi batas maksimum ${maxBytes} byte.`,
            413,
          ),
        );
        return;
      }
      controller.enqueue(chunk);
    },
  });
}

/**
 * Streams a ReadableStream into a single Uint8Array while enforcing a hard byte cap
 * BEFORE buffering and optionally validating `%PDF-` magic bytes on the initial bytes.
 */
export async function readStreamWithByteLimit(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number = DEFAULT_SAFE_FETCH_MAX_BYTES,
  options?: { requirePdfMagic?: boolean },
): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  let magicChecked = !options?.requirePdfMagic;
  const magicPrefix = new Uint8Array(PDF_MAGIC_BYTES.byteLength);
  let magicCollected = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;

      if (!magicChecked) {
        const needed = PDF_MAGIC_BYTES.byteLength - magicCollected;
        const take = Math.min(needed, value.byteLength);
        magicPrefix.set(value.subarray(0, take), magicCollected);
        magicCollected += take;
        if (magicCollected >= PDF_MAGIC_BYTES.byteLength) {
          assertPdfMagicBytes(magicPrefix);
          magicChecked = true;
        }
      }

      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new SafeFetchError(
          "PAYLOAD_TOO_LARGE",
          `Ukuran respons melebihi batas maksimum ${maxBytes} byte.`,
          413,
        );
      }

      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  if (!magicChecked) {
    assertPdfMagicBytes(magicPrefix.subarray(0, magicCollected));
  }

  const result = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

export interface SafeFetchOptions {
  headers?: HeadersInit;
  method?: "GET" | "HEAD";
  timeoutMs?: number;
  maxRedirects?: number;
  maxBytes?: number;
  signal?: AbortSignal;
  /** Optional fetch implementation override for unit tests. */
  fetchImpl?: typeof fetch;
}

function isRedirectStatus(status: number): boolean {
  return (
    status === 301 ||
    status === 302 ||
    status === 303 ||
    status === 307 ||
    status === 308
  );
}

function wrapBodyWithCleanup(
  body: ReadableStream<Uint8Array>,
  onCleanup: () => void,
): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          onCleanup();
          controller.close();
          return;
        }
        controller.enqueue(value);
      } catch (err) {
        onCleanup();
        controller.error(err);
      }
    },
    async cancel(reason) {
      onCleanup();
      await reader.cancel(reason).catch(() => undefined);
    },
  });
}

/**
 * Fetches a verified HTTPS `*.bps.go.id` URL with Zero-TOCTOU DNS/IP validation,
 * manual redirect enforcement (max 3 hops, every hop re-validated), total transfer
 * timeout, and optional streaming byte limit.
 */
export async function safeFetchBpsUrl(
  rawUrl: string,
  options: SafeFetchOptions = {},
): Promise<Response> {
  if (!isSafeBpsHttpsUrl(rawUrl)) {
    throw new SafeFetchError(
      "INVALID_URL",
      "URL tidak valid atau bukan domain resmi HTTPS *.bps.go.id.",
      400,
    );
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_SAFE_FETCH_TIMEOUT_MS;
  const maxRedirects = options.maxRedirects ?? DEFAULT_SAFE_FETCH_MAX_REDIRECTS;
  const maxBytes = options.maxBytes ?? DEFAULT_SAFE_FETCH_MAX_BYTES;
  const method = options.method ?? "GET";

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) {
      clearTimeout(timer);
      controller.abort();
    } else {
      options.signal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  const cleanup = () => {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onExternalAbort);
  };

  let currentUrl = rawUrl.trim();

  try {
    for (let hop = 0; hop <= maxRedirects; hop += 1) {
      const response = options.fetchImpl
        ? await options.fetchImpl(currentUrl, {
            method,
            headers: options.headers,
            redirect: "manual",
            signal: controller.signal,
          })
        : ((await undiciFetch(currentUrl, {
            method,
            headers: options.headers as never,
            redirect: "manual",
            signal: controller.signal,
            dispatcher: getSafeUndiciAgent(),
          })) as unknown as Response);

      if (isRedirectStatus(response.status)) {
        // Drain/cancel redirect body before following
        await response.body?.cancel().catch(() => undefined);

        if (hop >= maxRedirects) {
          cleanup();
          throw new SafeFetchError(
            "TOO_MANY_REDIRECTS",
            `Terlalu banyak pengalihan URL (maksimal ${maxRedirects}).`,
            502,
          );
        }

        const location = response.headers.get("location")?.trim();
        if (!location) {
          cleanup();
          throw new SafeFetchError(
            "REDIRECT_BLOCKED",
            "Respons redirect tidak menyertakan header Location yang valid.",
            502,
          );
        }

        let resolvedTarget: string;
        try {
          resolvedTarget = new URL(location, currentUrl).toString();
        } catch {
          cleanup();
          throw new SafeFetchError(
            "REDIRECT_BLOCKED",
            "Target redirect tidak valid.",
            502,
          );
        }

        if (!isSafeBpsHttpsUrl(resolvedTarget)) {
          cleanup();
          throw new SafeFetchError(
            "REDIRECT_BLOCKED",
            "Pengalihan URL ke luar domain resmi HTTPS *.bps.go.id ditolak.",
            502,
          );
        }

        currentUrl = resolvedTarget;
        continue;
      }

      const contentLengthHeader = response.headers.get("content-length");
      if (contentLengthHeader) {
        const declared = Number(contentLengthHeader);
        if (Number.isFinite(declared) && declared > maxBytes) {
          await response.body?.cancel().catch(() => undefined);
          cleanup();
          throw new SafeFetchError(
            "PAYLOAD_TOO_LARGE",
            `Ukuran berkas melebihi batas maksimum ${maxBytes} byte.`,
            413,
          );
        }
      }

      if (!response.body) {
        cleanup();
        return response;
      }

      const limitedStream = wrapBodyWithCleanup(
        response.body.pipeThrough(createByteLimitStream(maxBytes)),
        cleanup,
      );

      return new Response(limitedStream, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
    }

    cleanup();
    throw new SafeFetchError(
      "TOO_MANY_REDIRECTS",
      `Terlalu banyak pengalihan URL (maksimal ${maxRedirects}).`,
      502,
    );
  } catch (err) {
    cleanup();
    if (err instanceof SafeFetchError) {
      throw err;
    }
    if (timedOut) {
      throw new SafeFetchError(
        "TIMEOUT",
        "Waktu tunggu koneksi ke portal BPS habis.",
        504,
      );
    }
    // Check nested undici cause for SafeFetchError (e.g. SSRF_BLOCKED from safeDnsLookup)
    const cause =
      typeof err === "object" && err !== null && "cause" in err
        ? (err as { cause?: unknown }).cause
        : undefined;
    if (cause instanceof SafeFetchError) {
      throw cause;
    }
    throw new SafeFetchError(
      "UPSTREAM_ERROR",
      "Gagal mengambil data dari portal resmi BPS.",
      502,
    );
  }
}
