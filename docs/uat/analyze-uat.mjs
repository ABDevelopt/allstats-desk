#!/usr/bin/env node
/**
 * Pengolah Hasil & Analisis UAT Allstats Desk (100% lokal / offline, tanpa dependensi eksternal)
 *
 * Cara pakai:
 *   1. Unduh hasil Google Form sebagai CSV (File -> Download -> Comma Separated Values .csv).
 *   2. Jalankan:
 *        node docs/uat/analyze-uat.mjs path/ke/hasil-uat.csv [output-laporan.md]
 *   3. Output default ditulis ke `docs/uat/laporan-uat.md`.
 */

import fs from "node:fs";
import path from "node:path";

/** Parser CSV standar RFC-4180 (mendukung tanda kutip, koma dalam sel, dan baris baru). */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let inQuotes = false;

  const clean = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\r" && next === "\n") {
      row.push(cell.trim());
      if (row.some((v) => v !== "")) rows.push(row);
      row = [];
      cell = "";
      i++;
    } else if (ch === "\n") {
      row.push(cell.trim());
      if (row.some((v) => v !== "")) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell.trim());
    if (row.some((v) => v !== "")) rows.push(row);
  }
  return rows;
}

function findCol(headers, pattern) {
  return headers.findIndex((h) => pattern.test(h));
}

function mean(nums) {
  if (nums.length === 0) return 0;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

function pct(part, total) {
  if (!total) return "0,0%";
  return `${((part / total) * 100).toFixed(1).replace(".", ",")}%`;
}

function fmt2(n) {
  return Number.isFinite(n) ? n.toFixed(2).replace(".", ",") : "0,00";
}

function countBy(items) {
  const map = new Map();
  for (const item of items) {
    const key = (item || "").trim();
    if (!key) continue;
    map.set(key, (map.get(key) ?? 0) + 1);
  }
  return [...map.entries()].sort((a, b) => b[1] - a[1]);
}

function main() {
  const inputPath = process.argv[2];
  const outputPath = process.argv[3] || path.join("docs", "uat", "laporan-uat.md");

  if (!inputPath) {
    console.error("Pemakaian: node docs/uat/analyze-uat.mjs <file-hasil.csv> [output.md]");
    process.exit(1);
  }

  const raw = fs.readFileSync(inputPath, "utf8");
  const parsed = parseCsv(raw);
  if (parsed.length < 2) {
    console.error("CSV tidak memiliki baris respons.");
    process.exit(1);
  }

  const headers = parsed[0];
  const records = parsed.slice(1);
  const total = records.length;

  const colRole = findCol(headers, /1\.\s*Peran/i);
  const colFreq = findCol(headers, /2\.\s*Seberapa\s+sering/i);
  const colDevice = findCol(headers, /3\.\s*Perangkat/i);
  const colTaskNote = findCol(headers, /5\.\s*Jika\s+ada\s+tugas/i);
  const colCompare = findCol(headers, /16\.\s*Dibandingkan/i);
  const colCsat = findCol(headers, /17\.\s*Penilaian\s+kepuasan/i);
  const colNps = findCol(headers, /18\.\s*Seberapa\s+besar/i);
  const colIssues = findCol(headers, /19\.\s*Kendala/i);
  const colFav = findCol(headers, /20\.\s*Fitur/i);
  const colImprove = findCol(headers, /21\.\s*Perbaikan/i);

  const taskSpecs = [
    { label: "Tugas 1: Data Indikator Wilayah", re: /Tugas\s*1/i },
    { label: "Tugas 2: Publikasi & Sampul", re: /Tugas\s*2/i },
    { label: "Tugas 3: BRS & Ekstraksi PDF", re: /Tugas\s*3/i },
    { label: "Tugas 4: Pertanyaan Lanjutan", re: /Tugas\s*4/i },
    { label: "Tugas 5: Panel Tabel & Unduh", re: /Tugas\s*5/i },
  ];

  const likertSpecs = [
    { code: "Q6", group: "akurasi", label: "Ketepatan Wilayah", re: /6\.\s*Ketepatan/i },
    { code: "Q7", group: "akurasi", label: "Akurasi & Kesesuaian Sumber", re: /7\.\s*Akurasi/i },
    { code: "Q8", group: "akurasi", label: "Kejelasan Tautan Sumber", re: /8\.\s*Kejelasan/i },
    { code: "Q9", group: "akurasi", label: "Sampul & Identitas Publikasi", re: /9\.\s*Kualitas\s+Sampul/i },
    { code: "Q10", group: "pdf", label: "Kerapian Tabel PDF", re: /10\.\s*Kerapian\s+Tabel/i },
    { code: "Q11", group: "pdf", label: "Kelengkapan Daftar Tabel PDF", re: /11\.\s*Kelengkapan/i },
    { code: "Q12", group: "ux", label: "Kemudahan Penggunaan", re: /12\.\s*Kemudahan\s+Penggunaan/i },
    { code: "Q13", group: "ux", label: "Kenyamanan Tampilan", re: /13\.\s*Kenyamanan/i },
    { code: "Q14", group: "ux", label: "Eksplorasi & Unduh Data", re: /14\.\s*Kemudahan\s+Eksplorasi/i },
    { code: "Q15", group: "ux", label: "Kecepatan Respons", re: /15\.\s*Kecepatan/i },
  ];

  // 1. Task completion
  const taskResults = taskSpecs.map((spec) => {
    const idx = findCol(headers, spec.re);
    let full = 0;
    let partial = 0;
    let fail = 0;
    let skip = 0;
    if (idx !== -1) {
      for (const r of records) {
        const val = (r[idx] || "").toLowerCase();
        if (val.includes("berhasil penuh")) full++;
        else if (val.includes("berhasil sebagian")) partial++;
        else if (val.includes("gagal")) fail++;
        else if (val.includes("tidak sempat")) skip++;
      }
    }
    const attempted = full + partial + fail;
    const rate = attempted > 0 ? (full + partial) / attempted : 0;
    return { ...spec, full, partial, fail, skip, attempted, rate };
  });

  const avgTaskRate = mean(taskResults.filter((t) => t.attempted > 0).map((t) => t.rate));

  // 2. Likert items & dimension aggregates
  const likertResults = likertSpecs.map((spec) => {
    const idx = findCol(headers, spec.re);
    const vals = [];
    const desktopVals = [];
    const mobileVals = [];
    if (idx !== -1) {
      for (const r of records) {
        const n = Number.parseFloat(r[idx]);
        if (!Number.isFinite(n)) continue;
        vals.push(n);
        const dev = colDevice !== -1 ? (r[colDevice] || "").toLowerCase() : "";
        if (dev.includes("desktop") || dev.includes("laptop")) desktopVals.push(n);
        else if (dev.includes("mobile") || dev.includes("ponsel") || dev.includes("tablet")) {
          mobileVals.push(n);
        }
      }
    }
    const top2 = vals.filter((v) => v >= 4).length;
    return {
      ...spec,
      avg: mean(vals),
      top2Rate: vals.length > 0 ? top2 / vals.length : 0,
      desktopAvg: desktopVals.length > 0 ? mean(desktopVals) : null,
      mobileAvg: mobileVals.length > 0 ? mean(mobileVals) : null,
      count: vals.length,
    };
  });

  const dimAkurasi = mean(likertResults.filter((l) => l.group === "akurasi").map((l) => l.avg));
  const dimPdf = mean(likertResults.filter((l) => l.group === "pdf").map((l) => l.avg));
  const dimUx = mean(likertResults.filter((l) => l.group === "ux").map((l) => l.avg));

  // 3. CSAT & NPS
  const csatVals = colCsat !== -1 ? records.map((r) => Number.parseFloat(r[colCsat])).filter(Number.isFinite) : [];
  const avgCsat = mean(csatVals);

  const npsVals = colNps !== -1 ? records.map((r) => Number.parseFloat(r[colNps])).filter(Number.isFinite) : [];
  const promoters = npsVals.filter((v) => v >= 9).length;
  const passives = npsVals.filter((v) => v >= 7 && v <= 8).length;
  const detractors = npsVals.filter((v) => v <= 6).length;
  const npsScore = npsVals.length > 0 ? ((promoters - detractors) / npsVals.length) * 100 : 0;

  // 4. Kendala (checkbox multi-select; Google Forms joins choices with ", " or "; ")
  const knownIssues = [
    "Tidak ada kendala berarti",
    "Waktu muat jawaban / ekstraksi PDF terlalu lama",
    "Format tabel hasil ekstraksi PDF masih berantakan (header/kolom bergeser)",
    "Publikasi/BRS yang dicari tidak muncul atau salah edisi tahun",
    "Gambar sampul publikasi gagal tampil",
    "Wilayah yang diproses tidak sesuai permintaan",
    "Tampilan di layar HP / layar sempit terasa sempit atau terpotong",
    "Gagal mengunduh file tabel (CSV/Excel/JSON)",
    "Pesan galat / error server",
  ];
  const issueCounts = knownIssues
    .map((label) => {
      let count = 0;
      if (colIssues !== -1) {
        for (const r of records) {
          if ((r[colIssues] || "").includes(label)) count++;
        }
      }
      return { label, count };
    })
    .filter((i) => i.count > 0)
    .sort((a, b) => b.count - a.count);

  const roles = colRole !== -1 ? countBy(records.map((r) => r[colRole])) : [];
  const freqs = colFreq !== -1 ? countBy(records.map((r) => r[colFreq])) : [];
  const devices = colDevice !== -1 ? countBy(records.map((r) => r[colDevice])) : [];
  const compares = colCompare !== -1 ? countBy(records.map((r) => r[colCompare])) : [];

  const taskNotes = colTaskNote !== -1 ? records.map((r) => r[colTaskNote]).filter(Boolean) : [];
  const favNotes = colFav !== -1 ? records.map((r) => r[colFav]).filter(Boolean) : [];
  const improveNotes = colImprove !== -1 ? records.map((r) => r[colImprove]).filter(Boolean) : [];

  const kpiRows = [
    { name: "Rata-rata Task Completion Rate", val: pct(avgTaskRate * 100, 100), target: ">= 85,0%", pass: avgTaskRate >= 0.85 },
    { name: "Akurasi & Sumber (Q6-Q9)", val: `${fmt2(dimAkurasi)} / 5,00`, target: ">= 4,20", pass: dimAkurasi >= 4.2 },
    { name: "Kualitas Ekstraksi PDF (Q10-Q11)", val: `${fmt2(dimPdf)} / 5,00`, target: ">= 4,00", pass: dimPdf >= 4.0 },
    { name: "Kemudahan Pakai & Kecepatan (Q12-Q15)", val: `${fmt2(dimUx)} / 5,00`, target: ">= 4,00", pass: dimUx >= 4.0 },
    { name: "Kepuasan Keseluruhan / CSAT (Q17)", val: `${fmt2(avgCsat)} / 5,00`, target: ">= 4,00", pass: avgCsat >= 4.0 },
    { name: "Net Promoter Score / NPS (Q18)", val: fmt2(npsScore), target: ">= 30,00", pass: npsScore >= 30 },
  ];

  const lines = [
    "# Laporan Analisis Pengujian Pengguna (UAT) Allstats Desk",
    "",
    `- **Tanggal Pengolahan:** ${new Date().toISOString().slice(0, 10)}`,
    `- **Total Responden Valid:** ${total} penguji`,
    "",
    "## 1. Ringkasan KPI Kelulusan",
    "",
    "| Metrik KPI | Hasil | Target | Status |",
    "| --- | ---: | ---: | :---: |",
    ...kpiRows.map((k) => `| ${k.name} | ${k.val} | ${k.target} | ${k.pass ? "LULUS" : "PERLU PERBAIKAN"} |`),
    "",
    "## 2. Profil Penguji",
    "",
    "### Peran",
    ...roles.map(([k, v]) => `- ${k}: **${v}** (${pct(v, total)})`),
    "",
    "### Frekuensi Pencarian Data BPS",
    ...freqs.map(([k, v]) => `- ${k}: **${v}** (${pct(v, total)})`),
    "",
    "### Perangkat Pengujian",
    ...devices.map(([k, v]) => `- ${k}: **${v}** (${pct(v, total)})`),
    "",
    "## 3. Task Completion Rate (Skenario Tugas 1-5)",
    "",
    "| Skenario | Berhasil Penuh | Sebagian | Gagal | Dilewati | Completion Rate |",
    "| --- | ---: | ---: | ---: | ---: | ---: |",
    ...taskResults.map(
      (t) =>
        `| ${t.label} | ${t.full} | ${t.partial} | ${t.fail} | ${t.skip} | **${pct(
          t.full + t.partial,
          t.attempted,
        )}** |`,
    ),
    "",
    "## 4. Evaluasi Dimensi (Skala 1-5) & Komparasi Desktop vs Mobile",
    "",
    "| Butir | Rata-rata | Top-2-Box (4-5) | Desktop | Mobile/Tablet |",
    "| --- | ---: | ---: | ---: | ---: |",
    ...likertResults.map(
      (l) =>
        `| ${l.code} ${l.label} | **${fmt2(l.avg)}** | ${pct(l.top2Rate * l.count, l.count)} | ${
          l.desktopAvg !== null ? fmt2(l.desktopAvg) : "-"
        } | ${l.mobileAvg !== null ? fmt2(l.mobileAvg) : "-"} |`,
    ),
    "",
    "## 5. Perbandingan vs Pencarian Manual & NPS",
    "",
    ...compares.map(([k, v]) => `- ${k}: **${v}** (${pct(v, total)})`),
    `- **NPS:** **${fmt2(npsScore)}** (Promoter 9-10: ${promoters}, Passive 7-8: ${passives}, Detractor 0-6: ${detractors})`,
    "",
    "## 6. Peringkat Kendala Terbanyak (Pareto)",
    "",
    "| Kendala | Jumlah Laporan | % Penguji |",
    "| --- | ---: | ---: |",
    ...(issueCounts.length > 0
      ? issueCounts.map((i) => `| ${i.label} | ${i.count} | ${pct(i.count, total)} |`)
      : ["| Belum ada laporan kendala | 0 | 0,0% |"]),
    "",
    "## 7. Ringkasan Masukan Terbuka",
    "",
    "### Catatan Tugas Gagal / Sebagian (Q5)",
    ...(taskNotes.length > 0 ? taskNotes.map((n) => `- ${n}`) : ["- Tidak ada catatan."]),
    "",
    "### Fitur Paling Disukai (Q20)",
    ...(favNotes.length > 0 ? favNotes.map((n) => `- ${n}`) : ["- Tidak ada catatan."]),
    "",
    "### Saran Perbaikan Mendesak (Q21)",
    ...(improveNotes.length > 0 ? improveNotes.map((n) => `- ${n}`) : ["- Tidak ada catatan."]),
    "",
  ];

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, lines.join("\n"), "utf8");

  console.log(
    `Selesai menganalisis ${total} responden -> ${outputPath} | Completion: ${pct(
      avgTaskRate * 100,
      100,
    )} | Akurasi: ${fmt2(dimAkurasi)} | PDF: ${fmt2(dimPdf)} | UX: ${fmt2(dimUx)} | NPS: ${fmt2(npsScore)}`,
  );
}

main();
