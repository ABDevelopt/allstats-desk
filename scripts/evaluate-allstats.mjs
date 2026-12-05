/**
 * Live Evaluation Runner for Allstats Desk (http://localhost:3050).
 * Evaluates 15 real-world queries across 5 categories, scores each response objectively
 * (0-100 across 5 dimensions), and exports structured CSV (UTF-8 BOM, RFC-4180) and JSON reports.
 *
 * Usage:
 *   node scripts/evaluate-allstats.mjs
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..");
const BASE_URL = process.env.ALLSTATS_URL || "http://localhost:3050";

const EVALUATION_CASES = [
  // 1. Bahasa Awam -> Indikator Resmi (5)
  {
    id: "Q01",
    kategori: "Bahasa Awam",
    query: "daya beli petani kalimantan timur",
    expectedType: "data",
    expectedDomain: "6400",
    expectedConcepts: ["bps:ntp"],
    expectedAnswerKeywords: ["ntp", "nilai tukar petani"],
  },
  {
    id: "Q02",
    kategori: "Bahasa Awam",
    query: "kesenjangan kaya miskin indonesia",
    expectedType: "data",
    expectedDomain: "0000",
    expectedConcepts: ["bps:gini_ratio"],
    expectedAnswerKeywords: ["gini"],
  },
  {
    id: "Q03",
    kategori: "Bahasa Awam",
    query: "tingkat isian hotel bali",
    expectedType: "data",
    expectedDomain: "5100",
    expectedConcepts: ["bps:tpk"],
    expectedAnswerKeywords: ["tpk", "penghunian kamar"],
  },
  {
    id: "Q04",
    kategori: "Bahasa Awam",
    query: "harga sembako naik 2025 indonesia",
    expectedType: "data",
    expectedDomain: "0000",
    expectedConcepts: ["bps:inflasi"],
    expectedAnswerKeywords: ["inflasi", "2025"],
  },
  {
    id: "Q05",
    kategori: "Bahasa Awam",
    query: "jumlah orang nganggur jawa barat",
    expectedType: "data",
    expectedDomain: "3200",
    expectedConcepts: ["bps:tpt"],
    expectedAnswerKeywords: ["pengangguran", "jawa barat"],
  },

  // 2. Akronim & Istilah Teknis Sulit (3)
  {
    id: "Q06",
    kategori: "Istilah Teknis",
    query: "data P1 dan P2 kemiskinan jawa tengah",
    expectedType: "data",
    expectedDomain: "3300",
    expectedConcepts: ["bps:p1", "bps:p2"],
    expectedAnswerKeywords: ["kedalaman", "keparahan"],
  },
  {
    id: "Q07",
    kategori: "Istilah Teknis",
    query: "berapa nilai IPM kabupaten penajam paser utara",
    expectedType: "data",
    expectedDomain: "6409",
    expectedConcepts: ["bps:ipm"],
    expectedAnswerKeywords: ["ipm", "penajam"],
  },
  {
    id: "Q08",
    kategori: "Istilah Teknis",
    query: "proporsi pemuda NEET indonesia",
    expectedType: "data",
    expectedDomain: "0000",
    expectedConcepts: ["bps:neet"],
    expectedAnswerKeywords: ["neet"],
  },

  // 3. Pertanyaan Konsep / Disambiguasi Murni (3)
  {
    id: "Q09",
    kategori: "Konsep & Disambiguasi",
    query: "apa bedanya PDRB ADHB dan ADHK?",
    expectedType: "concept",
    expectedDomain: "all",
    expectedConcepts: ["bps:pdrb_adhb", "bps:pdrb_adhk"],
    expectedAnswerKeywords: ["berlaku", "konstan", "tahun dasar"],
  },
  {
    id: "Q10",
    kategori: "Konsep & Disambiguasi",
    query: "apa beda KBJI dan KBLI?",
    expectedType: "concept",
    expectedDomain: "all",
    expectedConcepts: ["bps:kbji", "bps:kbli"],
    expectedAnswerKeywords: ["jabatan", "lapangan usaha"],
  },
  {
    id: "Q11",
    kategori: "Konsep & Disambiguasi",
    query: "apa saja komponen penyusun IPM BPS?",
    expectedType: "concept",
    expectedDomain: "all",
    expectedConcepts: ["bps:ipm"],
    expectedAnswerKeywords: ["harapan hidup", "lama sekolah", "pengeluaran"],
  },

  // 4. Freshness & Publikasi Daerah (2)
  {
    id: "Q12",
    kategori: "Publikasi Daerah",
    query: "publikasi dalam angka kabupaten penajam paser utara",
    expectedType: "publication",
    expectedDomain: "6409",
    expectedConcepts: [],
    expectedAnswerKeywords: ["dalam angka", "penajam"],
  },
  {
    id: "Q13",
    kategori: "Data Regional",
    query: "pertumbuhan ekonomi kalimantan timur",
    expectedType: "data",
    expectedDomain: "6400",
    expectedConcepts: ["bps:lpe"],
    expectedAnswerKeywords: ["pdrb", "kalimantan timur"],
  },

  // 5. Long-Tail Pass-Through (2)
  {
    id: "Q14",
    kategori: "Long-Tail Pass-Through",
    query: "produksi buah durian kalimantan timur",
    expectedType: "longtail",
    expectedDomain: "6400",
    expectedConcepts: [],
    expectedAnswerKeywords: ["durian", "kalimantan timur"],
  },
  {
    id: "Q15",
    kategori: "Long-Tail Pass-Through",
    query: "jumlah menara telekomunikasi bts",
    expectedType: "longtail",
    expectedDomain: "all",
    expectedConcepts: [],
    expectedAnswerKeywords: ["menara", "bts"],
  },
];

function escapeCsv(val) {
  if (val === null || val === undefined) return "";
  const s = String(val);
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function getGrade(score) {
  if (score >= 90) return "Sangat Baik (A)";
  if (score >= 80) return "Baik (B)";
  if (score >= 70) return "Cukup (C)";
  return "Perlu Perbaikan (D)";
}

async function fetchOntology(q) {
  const t0 = performance.now();
  try {
    const res = await fetch(`${BASE_URL}/api/ontology?q=${encodeURIComponent(q)}`, {
      signal: AbortSignal.timeout(15_000),
    });
    const ms = Math.round((performance.now() - t0) * 10) / 10;
    if (!res.ok) return { ok: false, ms, data: null };
    return { ok: true, ms, data: await res.json() };
  } catch (err) {
    return {
      ok: false,
      ms: Math.round((performance.now() - t0) * 10) / 10,
      data: null,
      error: String(err?.message || err),
    };
  }
}

async function fetchChat(message) {
  const t0 = performance.now();
  try {
    const res = await fetch(`${BASE_URL}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message }),
      signal: AbortSignal.timeout(120_000),
    });
    const ms = Math.round(performance.now() - t0);
    if (!res.ok) {
      return { ok: false, status: res.status, ms, data: null };
    }
    return { ok: true, status: res.status, ms, data: await res.json() };
  } catch (err) {
    return {
      ok: false,
      status: 408,
      ms: Math.round(performance.now() - t0),
      data: null,
      error: String(err?.message || err),
    };
  }
}

function evaluateCase(tc, ontRes, chatRes) {
  const ont = ontRes.data;
  const chat = chatRes.data;
  const notes = [];

  const matchedConceptIds = (ont?.matches ?? []).map((m) => m.id);
  const resolvedDomainId = chat?.resolvedDomain?.domain_id ?? "unknown";
  const resolvedDomainName = chat?.resolvedDomain?.domain_name ?? "unknown";
  const tables = chat?.tables ?? [];
  const charts = chat?.charts ?? [];
  const resources = chat?.resources ?? [];
  const sources = chat?.sources ?? [];
  const toolsCalled = chat?.toolsCalled ?? [];
  const answer = String(chat?.answer ?? "");
  const answerLower = answer.toLowerCase();

  // 1. Skor Ontologi / Pass-Through (0..20)
  let skorOntologi = 0;
  if (tc.expectedType === "longtail") {
    if (ont?.activated === false) {
      skorOntologi = 20;
      notes.push("Pass-through ontologi bersih (0% false positive).");
    } else {
      skorOntologi = 0;
      notes.push(`False positive ontologi: [${matchedConceptIds.join(", ")}].`);
    }
  } else if (tc.expectedConcepts.length === 0) {
    skorOntologi = 20;
    notes.push("Query publikasi umum ditangani tanpa bias konsep.");
  } else {
    const foundCount = tc.expectedConcepts.filter((id) =>
      matchedConceptIds.includes(id),
    ).length;
    if (foundCount === tc.expectedConcepts.length) {
      skorOntologi = 20;
    } else if (foundCount > 0) {
      skorOntologi = 14;
      notes.push(`Hanya ${foundCount}/${tc.expectedConcepts.length} konsep target terdeteksi.`);
    } else {
      skorOntologi = 0;
      notes.push(`Konsep target [${tc.expectedConcepts.join(", ")}] tidak terdeteksi.`);
    }
  }

  // 2. Skor Ketepatan Wilayah (0..20)
  let skorWilayah = 0;
  if (resolvedDomainId === tc.expectedDomain) {
    skorWilayah = 20;
  } else if (
    tc.expectedDomain !== "all" &&
    resolvedDomainId.slice(0, 2) === tc.expectedDomain.slice(0, 2)
  ) {
    skorWilayah = 12;
    notes.push(`Wilayah setingkat provinsi (${resolvedDomainId}), target ${tc.expectedDomain}.`);
  } else {
    skorWilayah = 0;
    notes.push(`Wilayah terdeteksi ${resolvedDomainId} (${resolvedDomainName}), target ${tc.expectedDomain}.`);
  }

  // 3. Skor Kualitas Hasil & Kelengkapan Data (0..30)
  let skorHasil = 0;
  const kwHits = tc.expectedAnswerKeywords.filter((k) => answerLower.includes(k));
  const kwRatio =
    tc.expectedAnswerKeywords.length > 0
      ? kwHits.length / tc.expectedAnswerKeywords.length
      : 1;

  if (!chatRes.ok || !answer.trim()) {
    skorHasil = 0;
    notes.push(`Gagal mendapat jawaban valid (HTTP ${chatRes.status}).`);
  } else if (tc.expectedType === "concept") {
    if (kwRatio >= 0.8 && toolsCalled.length === 0) {
      skorHasil = 30;
      notes.push("Jawaban konsep akurat & langsung (0 tool call jaringan).");
    } else if (kwRatio >= 0.6) {
      skorHasil = 24;
      if (toolsCalled.length > 0) notes.push(`Memanggil ${toolsCalled.length} tool untuk pertanyaan konsep.`);
    } else {
      skorHasil = 12;
      notes.push("Jawaban konsep kurang mencakup kata kunci metodologi utama.");
    }
  } else if (tc.expectedType === "publication") {
    const pubHits = resources.filter((r) => r.kind === "publication").length;
    if (pubHits >= 1 && kwRatio >= 0.5) {
      skorHasil = 30;
      notes.push(`Menemukan ${pubHits} publikasi resmi relevan.`);
    } else if (sources.length >= 1) {
      skorHasil = 22;
      notes.push(`Menemukan ${sources.length} sumber relevan (bukan kartu publikasi langsung).`);
    } else {
      skorHasil = 8;
      notes.push("Publikasi target belum ditemukan.");
    }
  } else if (tc.expectedType === "longtail") {
    const hasHonestNotice =
      /belum tersedia|tidak ditemukan|belum ditemukan|tidak tersedia|terbatas|spesifik/i.test(
        answer,
      );
    if (tables.length >= 1 || resources.length >= 1 || hasHonestNotice) {
      skorHasil = 30;
      notes.push(
        tables.length > 0
          ? `Menemukan ${tables.length} tabel relevan.`
          : resources.length > 0
            ? `Menemukan ${resources.length} dokumen terkait tanpa mengarang angka.`
            : "Menyatakan secara jujur data belum tersedia tanpa halusinasi.",
      );
    } else {
      skorHasil = 15;
    }
  } else {
    // Quantitative data query
    if (tables.length >= 1 && kwRatio >= 0.5) {
      skorHasil = 30;
      notes.push(
        `Berhasil menarik ${tables.length} tabel resmi${charts.length > 0 ? ` + ${charts.length} grafik` : ""}.`,
      );
    } else if (tables.length >= 1) {
      skorHasil = 25;
      notes.push(`Menarik ${tables.length} tabel, cek kecocokan kata kunci jawaban.`);
    } else if (resources.length >= 1 || sources.length >= 1) {
      skorHasil = 20;
      notes.push(
        `Belum menarik tabel numerik langsung, namun menemukan ${Math.max(resources.length, sources.length)} sumber resmi BPS.`,
      );
    } else {
      skorHasil = 8;
      notes.push("Tidak menemukan tabel maupun sumber pendukung.");
    }
  }

  // 4. Skor Guardrail & Kepatuhan Allstats Desk (0..15)
  let skorGuardrail = 15;
  if (/web\s*api\s*bps|webapi\.bps\.go\.id\/v1/i.test(answer)) {
    skorGuardrail -= 5;
    notes.push("Pelanggaran Backdoor Principle: menyebut Web API / URL endpoint.");
  }
  if (/https?:\/\/www\.bps\.go\.id\/?(?:[\s)\]"']|$)/i.test(answer)) {
    skorGuardrail -= 5;
    notes.push("Memuat URL beranda umum bps.go.id.");
  }
  const hasNoisyTitle = [...tables, ...resources].some((x) =>
    /\(\d+\)\d{4}-\d{2}-\d{2}/.test(String(x.title ?? "")),
  );
  if (hasNoisyTitle) {
    skorGuardrail -= 5;
    notes.push("Terdapat judul infografis kotor ((N)YYYY-MM-DD).");
  }
  if (answer.includes("—")) {
    skorGuardrail -= 2;
    notes.push("Jawaban mengandung karakter em dash.");
  }
  skorGuardrail = Math.max(0, skorGuardrail);

  // 5. Skor Efisiensi Latensi (0..15)
  let skorLatensi = 6;
  if (tc.expectedType === "concept") {
    if (chatRes.ms <= 8_000) skorLatensi = 15;
    else if (chatRes.ms <= 15_000) skorLatensi = 11;
    else skorLatensi = 6;
  } else {
    if (chatRes.ms <= 15_000) skorLatensi = 15;
    else if (chatRes.ms <= 25_000) skorLatensi = 12;
    else if (chatRes.ms <= 35_000) skorLatensi = 9;
    else skorLatensi = 6;
  }

  const totalSkor =
    skorOntologi + skorWilayah + skorHasil + skorGuardrail + skorLatensi;

  return {
    id: tc.id,
    kategori: tc.kategori,
    query: tc.query,
    expected_domain: tc.expectedDomain,
    resolved_domain: resolvedDomainId,
    resolved_domain_name: resolvedDomainName,
    ontology_activated: Boolean(ont?.activated),
    ontology_concepts: matchedConceptIds,
    ontology_ms: ontRes.ms,
    chat_ms: chatRes.ms,
    mode: chat?.mode ?? "error",
    tools_called: toolsCalled,
    tables_count: tables.length,
    top_table: tables[0]?.title ?? "",
    charts_count: charts.length,
    resources_count: resources.length,
    top_resource: resources[0]?.title ?? "",
    sources_count: sources.length,
    ringkasan_hasil: answer.replace(/\s+/g, " ").trim().slice(0, 260),
    penilaian: {
      skor_ontologi_20: skorOntologi,
      skor_wilayah_20: skorWilayah,
      skor_hasil_30: skorHasil,
      skor_guardrail_15: skorGuardrail,
      skor_latensi_15: skorLatensi,
      total_skor_100: totalSkor,
      predikat: getGrade(totalSkor),
      lulus: totalSkor >= 80,
      catatan: notes.join(" "),
    },
  };
}

const rows = [];
for (const tc of EVALUATION_CASES) {
  process.stdout.write(`Evaluating ${tc.id} [${tc.kategori}] "${tc.query}" ... `);
  const [ontRes, chatRes] = await Promise.all([
    fetchOntology(tc.query),
    fetchChat(tc.query),
  ]);
  const evaluated = evaluateCase(tc, ontRes, chatRes);
  rows.push(evaluated);
  console.log(
    `${evaluated.penilaian.total_skor_100}/100 (${evaluated.penilaian.predikat}) | ${evaluated.chat_ms}ms | tables=${evaluated.tables_count} | res=${evaluated.resources_count}`,
  );
}

// Compute aggregate metrics
const totalQueries = rows.length;
const avgScore =
  Math.round(
    (rows.reduce((s, r) => s + r.penilaian.total_skor_100, 0) / totalQueries) * 100,
  ) / 100;
const passCount = rows.filter((r) => r.penilaian.lulus).length;
const avgChatMs = Math.round(
  rows.reduce((s, r) => s + r.chat_ms, 0) / totalQueries,
);
const avgOntMs =
  Math.round(
    (rows.reduce((s, r) => s + r.ontology_ms, 0) / totalQueries) * 10,
  ) / 10;

const byCategory = {};
for (const r of rows) {
  if (!byCategory[r.kategori]) {
    byCategory[r.kategori] = { count: 0, totalScore: 0, passed: 0 };
  }
  byCategory[r.kategori].count++;
  byCategory[r.kategori].totalScore += r.penilaian.total_skor_100;
  if (r.penilaian.lulus) byCategory[r.kategori].passed++;
}
const categorySummary = Object.fromEntries(
  Object.entries(byCategory).map(([k, v]) => [
    k,
    {
      jumlah_query: v.count,
      lulus: `${v.passed}/${v.count}`,
      rata_rata_skor: Math.round((v.totalScore / v.count) * 100) / 100,
    },
  ]),
);

const reportJson = {
  metadata: {
    aplikasi: "Allstats Desk",
    tanggal_evaluasi: new Date().toISOString(),
    target_url: BASE_URL,
    total_query: totalQueries,
    rubrik: {
      skor_ontologi: 20,
      skor_wilayah: 20,
      skor_hasil: 30,
      skor_guardrail: 15,
      skor_latensi: 15,
      ambang_lulus: 80,
    },
  },
  ringkasan: {
    rata_rata_skor: avgScore,
    predikat_keseluruhan: getGrade(avgScore),
    tingkat_kelulusan: `${passCount}/${totalQueries} (${Math.round((passCount / totalQueries) * 100)}%)`,
    rata_rata_latensi_chat_ms: avgChatMs,
    rata_rata_latensi_ontologi_ms: avgOntMs,
    per_kategori: categorySummary,
  },
  hasil_evaluasi: rows,
};

const outDir = path.join(projectRoot, "docs", "evaluation");
fs.mkdirSync(outDir, { recursive: true });

const jsonPath = path.join(outDir, "allstats-evaluation.json");
const csvPath = path.join(outDir, "allstats-evaluation.csv");

fs.writeFileSync(jsonPath, `${JSON.stringify(reportJson, null, 2)}\n`, "utf8");

const csvHeaders = [
  "id",
  "kategori",
  "query",
  "expected_domain",
  "resolved_domain",
  "resolved_domain_name",
  "ontology_activated",
  "ontology_concepts",
  "ontology_ms",
  "chat_ms",
  "mode",
  "tools_called",
  "tables_count",
  "top_table",
  "charts_count",
  "resources_count",
  "top_resource",
  "sources_count",
  "ringkasan_hasil",
  "skor_ontologi_20",
  "skor_wilayah_20",
  "skor_hasil_30",
  "skor_guardrail_15",
  "skor_latensi_15",
  "total_skor_100",
  "predikat",
  "lulus",
  "catatan_penilaian",
];

const csvLines = [
  csvHeaders.join(","),
  ...rows.map((r) =>
    [
      r.id,
      r.kategori,
      r.query,
      r.expected_domain,
      r.resolved_domain,
      r.resolved_domain_name,
      r.ontology_activated,
      r.ontology_concepts.join("; "),
      r.ontology_ms,
      r.chat_ms,
      r.mode,
      r.tools_called.join("; "),
      r.tables_count,
      r.top_table,
      r.charts_count,
      r.resources_count,
      r.top_resource,
      r.sources_count,
      r.ringkasan_hasil,
      r.penilaian.skor_ontologi_20,
      r.penilaian.skor_wilayah_20,
      r.penilaian.skor_hasil_30,
      r.penilaian.skor_guardrail_15,
      r.penilaian.skor_latensi_15,
      r.penilaian.total_skor_100,
      r.penilaian.predikat,
      r.penilaian.lulus ? "LULUS" : "PERLU_PERBAIKAN",
      r.penilaian.catatan,
    ]
      .map(escapeCsv)
      .join(","),
  ),
];

// UTF-8 with BOM so Microsoft Excel renders Indonesian text cleanly
fs.writeFileSync(csvPath, `\uFEFF${csvLines.join("\r\n")}\r\n`, "utf8");

console.log("\n=== RINGKASAN EVALUASI ===");
console.log(JSON.stringify(reportJson.ringkasan, null, 2));
console.log(`JSON saved: ${jsonPath}`);
console.log(`CSV saved:  ${csvPath}`);
