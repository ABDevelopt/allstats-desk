import { describe, expect, it } from "vitest";
import { isTrustedExternalQueryReferrer } from "@/lib/security/client-url";

describe("isTrustedExternalQueryReferrer", () => {
  it("mengizinkan referrer resmi bpsppu.com (HTTPS)", () => {
    expect(isTrustedExternalQueryReferrer("https://bpsppu.com/")).toBe(true);
    expect(isTrustedExternalQueryReferrer("https://www.bpsppu.com/indikator")).toBe(true);
  });

  it("menolak domain tidak terpercaya, HTTP non-lokal, port kustom, dan input kosong", () => {
    expect(isTrustedExternalQueryReferrer("")).toBe(false);
    expect(isTrustedExternalQueryReferrer("http://bpsppu.com/")).toBe(false);
    expect(isTrustedExternalQueryReferrer("https://bpsppu.com:8443/")).toBe(false);
    expect(isTrustedExternalQueryReferrer("https://bpsppu.com.evil.example/")).toBe(false);
    expect(isTrustedExternalQueryReferrer("https://evil.example/?ref=bpsppu.com")).toBe(false);
    expect(isTrustedExternalQueryReferrer("javascript:alert(1)")).toBe(false);
  });
});
