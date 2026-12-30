import {
  defaults as noseconeDefaults,
  nosecone,
  type Options as NoseconeOptions,
} from "@nosecone/next";
import { NextResponse, type NextRequest } from "next/server";
import { isAdminEnabled, isAdminRequestIpAllowed } from "@/lib/security/admin-auth";

const SAFE_REQUEST_ID_REGEX = /^[A-Za-z0-9._-]{1,128}$/;
const STATE_CHANGING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const PDF_IFRAME_CSP =
  "default-src 'none'; object-src 'self'; style-src 'unsafe-inline'; img-src 'self' data: blob:; frame-ancestors 'self'";
const PERMISSIONS_POLICY =
  "camera=(), microphone=(), geolocation=(), browsing-topics=()";

function resolveRequestId(request: NextRequest): string {
  const incoming = request.headers.get("x-request-id")?.trim();
  if (incoming && SAFE_REQUEST_ID_REGEX.test(incoming)) {
    return incoming;
  }
  return crypto.randomUUID();
}

function buildSecurityHeaders(nonce: string): Headers {
  const isDev = process.env.NODE_ENV === "development";
  const isProd = process.env.NODE_ENV === "production";

  const options: NoseconeOptions = {
    ...noseconeDefaults,
    crossOriginEmbedderPolicy: false,
    contentSecurityPolicy: {
      directives: {
        ...noseconeDefaults.contentSecurityPolicy.directives,
        defaultSrc: ["'self'"],
        scriptSrc: isDev
          ? ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", "'unsafe-eval'"]
          : ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "https://*.bps.go.id", "blob:", "data:"],
        fontSrc: ["'self'", "data:"],
        connectSrc: ["'self'"],
        mediaSrc: ["'self'"],
        frameSrc: ["'self'", "blob:"],
        workerSrc: ["'self'", "blob:"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: isProd,
      },
    },
    referrerPolicy: {
      policy: ["strict-origin-when-cross-origin"],
    },
    xFrameOptions: {
      action: "deny",
    },
  };

  return nosecone(options);
}

function isAllowedApiOrigin(request: NextRequest): boolean {
  const secFetchSite = request.headers
    .get("sec-fetch-site")
    ?.trim()
    .toLowerCase();
  if (secFetchSite === "cross-site") {
    return false;
  }

  const originHeader = request.headers.get("origin")?.trim();
  if (!originHeader) {
    // Allow non-browser / server-to-server / test requests without Origin
    return true;
  }

  if (originHeader.toLowerCase() === "null") {
    return false;
  }

  let parsedOrigin: URL;
  try {
    parsedOrigin = new URL(originHeader);
  } catch {
    return false;
  }

  if (parsedOrigin.protocol !== "https:" && parsedOrigin.protocol !== "http:") {
    return false;
  }

  const originHost = parsedOrigin.host.toLowerCase();
  const allowedHosts = new Set<string>();

  const nextUrlHost = request.nextUrl.host?.trim().toLowerCase();
  if (nextUrlHost) allowedHosts.add(nextUrlHost);

  const hostHeader = request.headers.get("host")?.split(",")[0]?.trim().toLowerCase();
  if (hostHeader) allowedHosts.add(hostHeader);

  const trustProxy = (process.env.TRUST_PROXY ?? "none").trim().toLowerCase();
  if (trustProxy !== "none") {
    const forwardedHost = request.headers
      .get("x-forwarded-host")
      ?.split(",")[0]
      ?.trim()
      .toLowerCase();
    if (forwardedHost) allowedHosts.add(forwardedHost);
  }

  const configuredSiteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configuredSiteUrl) {
    try {
      allowedHosts.add(new URL(configuredSiteUrl).host.toLowerCase());
    } catch {
      // Ignore invalid optional NEXT_PUBLIC_SITE_URL
    }
  }

  if (allowedHosts.has(originHost)) {
    return true;
  }

  if (
    process.env.NODE_ENV === "development" &&
    (parsedOrigin.hostname === "localhost" ||
      parsedOrigin.hostname === "127.0.0.1")
  ) {
    return true;
  }

  return false;
}

function applySecurityHeaders(
  response: NextResponse,
  securityHeaders: Headers,
  requestId: string,
  pathname: string,
): NextResponse {
  securityHeaders.forEach((value, key) => {
    response.headers.set(key, value);
  });

  response.headers.set("Permissions-Policy", PERMISSIONS_POLICY);
  response.headers.set("x-request-id", requestId);

  if (pathname === "/api/bps/pdf" || pathname.startsWith("/api/bps/pdf/")) {
    response.headers.set("Content-Security-Policy", PDF_IFRAME_CSP);
    response.headers.set("X-Frame-Options", "SAMEORIGIN");
  }

  return response;
}

export function proxy(request: NextRequest): NextResponse {
  const pathname = request.nextUrl.pathname;
  const requestId = resolveRequestId(request);
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const securityHeaders = buildSecurityHeaders(nonce);

  // Stealth fail-closed gate: return 404 when admin is disabled or IP is outside allowlist
  if (
    pathname === "/admin" ||
    pathname.startsWith("/admin/") ||
    pathname === "/api/admin" ||
    pathname.startsWith("/api/admin/")
  ) {
    if (!isAdminEnabled() || !isAdminRequestIpAllowed(request)) {
      const hidden = new NextResponse("Not Found", {
        status: 404,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
      return applySecurityHeaders(hidden, securityHeaders, requestId, pathname);
    }
  }

  if (
    pathname.startsWith("/api/") &&
    STATE_CHANGING_METHODS.has(request.method.toUpperCase()) &&
    !isAllowedApiOrigin(request)
  ) {
    const forbidden = NextResponse.json(
      { error: "Permintaan lintas situs tidak diizinkan." },
      { status: 403 },
    );
    return applySecurityHeaders(forbidden, securityHeaders, requestId, pathname);
  }

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("x-request-id", requestId);

  const cspValue = securityHeaders.get("content-security-policy");
  if (cspValue) {
    requestHeaders.set("Content-Security-Policy", cspValue);
  }

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });

  return applySecurityHeaders(response, securityHeaders, requestId, pathname);
}

export const config = {
  matcher: [
    {
      source:
        "/((?!_next/static|_next/image|favicon\\.ico|favicon\\.svg|apple-touch-icon\\.png|robots\\.txt|sitemap\\.xml).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
