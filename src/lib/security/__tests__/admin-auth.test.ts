import { NextRequest } from "next/server";
import { afterEach, describe, expect, it } from "vitest";
import { proxy } from "@/proxy";
import { createEphemeralTestCredential } from "@/lib/test-utils/ephemeral-keys";
import {
  isAdminEnabled,
  isIpInAdminAllowlist,
  requireAdminApiAccess,
  signAdminSessionToken,
  verifyAdminKey,
  verifyAdminSessionToken,
} from "../admin-auth";

describe("admin-auth stealth fail-closed security", () => {
  const prevEnabled = process.env.ADMIN_ENABLED;
  const prevKey = process.env.ADMIN_ACCESS_KEY;
  const prevIps = process.env.ADMIN_ALLOWED_IPS;

  afterEach(() => {
    if (prevEnabled === undefined) delete process.env.ADMIN_ENABLED;
    else process.env.ADMIN_ENABLED = prevEnabled;
    if (prevKey === undefined) delete process.env.ADMIN_ACCESS_KEY;
    else process.env.ADMIN_ACCESS_KEY = prevKey;
    if (prevIps === undefined) delete process.env.ADMIN_ALLOWED_IPS;
    else process.env.ADMIN_ALLOWED_IPS = prevIps;
  });

  it("stays disabled and returns stealth 404 on /admin and /api/admin/* by default", async () => {
    delete process.env.ADMIN_ENABLED;
    delete process.env.ADMIN_ACCESS_KEY;

    expect(isAdminEnabled()).toBe(false);
    expect(proxy(new NextRequest("http://localhost:3050/admin")).status).toBe(404);
    expect(proxy(new NextRequest("http://localhost:3050/api/admin/pdf")).status).toBe(404);
    const apiRes = await requireAdminApiAccess(new Request("http://localhost:3050/api/admin/pdf"));
    expect(apiRes?.status).toBe(404);
  });

  it("enforces IP/CIDR allowlist when ADMIN_ALLOWED_IPS is set", () => {
    process.env.ADMIN_ALLOWED_IPS = "127.0.0.1, 10.1.0.0/16";
    expect(isIpInAdminAllowlist("127.0.0.1")).toBe(true);
    expect(isIpInAdminAllowlist("10.1.42.9")).toBe(true);
    expect(isIpInAdminAllowlist("203.0.113.5")).toBe(false);
  });

  it("verifies access key and signed JWT session tokens cleanly", async () => {
    const ephemeralAdminKey = createEphemeralTestCredential("admin-key");
    process.env.ADMIN_ENABLED = "true";
    process.env.ADMIN_ACCESS_KEY = ephemeralAdminKey;
    delete process.env.ADMIN_ALLOWED_IPS;

    expect(isAdminEnabled()).toBe(true);
    expect(verifyAdminKey(ephemeralAdminKey)).toBe(true);
    expect(verifyAdminKey(createEphemeralTestCredential("other-key"))).toBe(false);

    const token = await signAdminSessionToken();
    expect(await verifyAdminSessionToken(token)).toBe(true);
    expect(await verifyAdminSessionToken(`${token}x`)).toBe(false);

    const unauth = await requireAdminApiAccess(new Request("http://localhost:3050/api/admin/pdf"));
    expect(unauth?.status).toBe(401);

    const authed = await requireAdminApiAccess(
      new Request("http://localhost:3050/api/admin/pdf", {
        headers: { cookie: `allstats_admin_session=${encodeURIComponent(token)}` },
      }),
    );
    expect(authed).toBeNull();
  });
});
