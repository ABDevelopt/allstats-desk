import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ADMIN_COOKIE_NAME, signAdminSessionToken } from "@/lib/security/admin-auth";
import { recordVisitDb, resetUsageDbForTest } from "@/lib/telemetry/usage-db";
import { createEphemeralTestCredential } from "@/lib/test-utils/ephemeral-keys";
import { GET } from "../route";

describe("/api/admin/visits", () => {
  let tmpDir = "";
  let prevUsageDb: string | undefined;
  let prevEnabled: string | undefined;
  let prevKey: string | undefined;
  let prevIps: string | undefined;

  beforeEach(() => {
    prevUsageDb = process.env.USAGE_DB_PATH;
    prevEnabled = process.env.ADMIN_ENABLED;
    prevKey = process.env.ADMIN_ACCESS_KEY;
    prevIps = process.env.ADMIN_ALLOWED_IPS;

    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "allstats-admin-visits-"));
    process.env.USAGE_DB_PATH = path.join(tmpDir, "usage.sqlite");
    delete process.env.ADMIN_ALLOWED_IPS;
    resetUsageDbForTest();
  });

  afterEach(() => {
    resetUsageDbForTest();
    if (prevUsageDb === undefined) delete process.env.USAGE_DB_PATH;
    else process.env.USAGE_DB_PATH = prevUsageDb;
    if (prevEnabled === undefined) delete process.env.ADMIN_ENABLED;
    else process.env.ADMIN_ENABLED = prevEnabled;
    if (prevKey === undefined) delete process.env.ADMIN_ACCESS_KEY;
    else process.env.ADMIN_ACCESS_KEY = prevKey;
    if (prevIps === undefined) delete process.env.ADMIN_ALLOWED_IPS;
    else process.env.ADMIN_ALLOWED_IPS = prevIps;

    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("returns 404 when admin is disabled and 401 when unauthenticated", async () => {
    process.env.ADMIN_ENABLED = "false";
    const disabledRes = await GET(new NextRequest("http://localhost/api/admin/visits"));
    expect(disabledRes.status).toBe(404);

    process.env.ADMIN_ENABLED = "true";
    process.env.ADMIN_ACCESS_KEY = createEphemeralTestCredential("admin-visits");
    const unauthRes = await GET(new NextRequest("http://localhost/api/admin/visits"));
    expect(unauthRes.status).toBe(401);
  });

  it("returns filtered JSON and formula-safe CSV for authenticated admins", async () => {
    process.env.ADMIN_ENABLED = "true";
    process.env.ADMIN_ACCESS_KEY = createEphemeralTestCredential("admin-visits");
    const token = await signAdminSessionToken();

    recordVisitDb({
      visitorHash: "aaaabbbbccccdddd",
      path: "/ontology",
      referrerHost: "=evil.example",
      deviceGroup: "desktop",
    });
    recordVisitDb({
      visitorHash: "1111222233334444",
      path: "/",
      deviceGroup: "bot",
    });

    const jsonRes = await GET(
      new NextRequest("http://localhost/api/admin/visits?days=7&excludeBots=1", {
        headers: { cookie: `${ADMIN_COOKIE_NAME}=${encodeURIComponent(token)}` },
      }),
    );
    expect(jsonRes.status).toBe(200);
    const json = (await jsonRes.json()) as {
      totals: { visits: number; botVisits: number };
      rows: Array<{ visitorId: string; path: string }>;
    };
    expect(json.totals.visits).toBe(1);
    expect(json.totals.botVisits).toBe(1);
    expect(json.rows[0]?.visitorId).toBe("aaaabbbb");
    expect(json.rows[0]?.path).toBe("/ontology");

    const csvRes = await GET(
      new NextRequest("http://localhost/api/admin/visits?days=7&excludeBots=1&format=csv", {
        headers: { cookie: `${ADMIN_COOKIE_NAME}=${encodeURIComponent(token)}` },
      }),
    );
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get("content-type")).toContain("text/csv");
    const csv = await csvRes.text();
    expect(csv).toContain("Waktu (ISO),ID Pengunjung,Halaman,Perangkat,Sumber Rujukan");
    expect(csv).toContain("'=evil.example");
    expect(csv).not.toContain(",bot,");
  });
});
