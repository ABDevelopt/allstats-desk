import { describe, expect, it } from "vitest";
import { runBpsDataAgent } from "@/lib/agent/orchestrator";
import {
  answerClassificationLocally,
  parseClassificationChatIntent,
} from "../classification-chat";
import { resolveBpsClassification, sanitizeClassificationLabel } from "../sqlite-store";

describe("classification-chat (KBLI 2025 & KBJI 2026)", () => {
  it("parses explicit, slash, and implicit business/job code queries without hijacking data queries", () => {
    expect(parseClassificationChatIntent("apa kode KBLI untuk warung makan?")).toMatchObject({
      scheme: "kbli2025",
      isCodeLookup: false,
    });
    expect(parseClassificationChatIntent("KBLI 56101")).toMatchObject({
      scheme: "kbli2025",
      query: "56101",
      isCodeLookup: true,
    });
    expect(parseClassificationChatIntent("/kbji guru SD")).toMatchObject({
      scheme: "kbji2026",
      explicitCommand: "/kbji",
      isCodeLookup: false,
    });
    expect(parseClassificationChatIntent("kode usaha bengkel motor")).toMatchObject({
      scheme: "kbli2025",
      isCodeLookup: false,
    });
    expect(parseClassificationChatIntent("kode pekerjaan satpam")).toMatchObject({
      scheme: "kbji2026",
      isCodeLookup: false,
    });

    // Must not hijack normal statistical queries or KBLI vs KBJI comparisons
    expect(parseClassificationChatIntent("apa bedanya KBLI dan KBJI?")).toBeNull();
    expect(parseClassificationChatIntent("jumlah usaha mikro Kalimantan Timur 2025")).toBeNull();
    expect(parseClassificationChatIntent("data pekerja berdasarkan KBJI 2026")).toBeNull();
    expect(parseClassificationChatIntent("apa itu KBLI?")).toBeNull();
    expect(parseClassificationChatIntent("inflasi Kota Surabaya")).toBeNull();
  });

  it("answers real KBLI 2025 business lookups using everyday Indonesian terms", () => {
    const warung = answerClassificationLocally("apa kode KBLI untuk warung makan?");
    expect(warung?.answer).toContain("56101");
    expect(warung?.answer).not.toContain("—");

    const kopi = answerClassificationLocally("kode KBLI kedai kopi");
    expect(kopi?.answer).toContain("56303");

    const bengkel = answerClassificationLocally("/kbli bengkel motor");
    expect(bengkel?.activeSkill).toBe("/kbli");
    expect(bengkel?.answer).toContain("95320");

    const kelontong = answerClassificationLocally("kode usaha toko kelontong");
    expect(kelontong?.answer).toContain("47112");

    const laundry = answerClassificationLocally("kode KBLI laundry");
    expect(laundry?.answer).toContain("96100");
  });

  it("answers real KBJI 2026 occupation lookups and exact code hierarchy", () => {
    const guru = answerClassificationLocally("apa kode KBJI untuk guru SD?");
    expect(guru?.answer).toContain("2341.01");
    expect(guru?.answer).toContain("Guru Sekolah Dasar");

    const supir = answerClassificationLocally("kode KBJI supir truk");
    expect(supir?.answer).toContain("8332");

    const prog = answerClassificationLocally("kode KBJI programmer");
    expect(prog?.answer).toContain("251");

    const satpam = answerClassificationLocally("kode pekerjaan satpam");
    expect(satpam?.answer).toContain("5414.01");

    const exact = answerClassificationLocally("KBLI kategori K");
    expect(exact?.answer).toContain("KBLI 2025 `K`");
    expect(exact?.answer).toContain("kbli2020:J");
    expect(exact?.answer).toContain("Turunan");
  });

  it("sanitizes corrupted trailing education code dumps in raw KBJI labels", () => {
    const dirty = "Pekerja Kasar YTDL Lainnya A. PENDIDIKAN MENENGAH: SMA/MA Rumpun/ Bidang Keahlian";
    expect(sanitizeClassificationLabel(dirty)).toBe("Pekerja Kasar YTDL Lainnya");

    const barista = resolveBpsClassification("barista", { scheme: "kbji2026", limit: 5 });
    for (const item of barista.matches) {
      expect(item.label).not.toContain("PENDIDIKAN MENENGAH");
      expect(item.label.length).toBeLessThanOrEqual(220);
    }
  });

  it("returns fast local answers through runBpsDataAgent with workingMemory set", async () => {
    const res = await runBpsDataAgent("kode KBLI kedai kopi");
    expect(res.answer).toContain("56303");
    expect(res.toolsCalled).toContain("resolve_bps_concept");
    expect(res.workingMemory?.activeTopic).toBe("KBLI 2025");

    const helpRes = await runBpsDataAgent("/kbji");
    expect(helpRes.activeSkill).toBe("/kbji");
    expect(helpRes.answer).toContain("kode KBJI guru SD");
  });
});
