import type { AgentResponsePayload } from "@/lib/bps/types";
import type { ConversationWorkingMemory } from "@/lib/security/history-token";
import { resolveBpsClassification, sanitizeClassificationLabel } from "./sqlite-store";
import type { ClassificationRecord } from "./types";

export type ClassificationChatScheme = "kbli2025" | "kbji2026";

export interface ClassificationChatIntent {
  scheme: ClassificationChatScheme;
  /** Cleaned business/job phrase or explicit classification code. */
  query: string;
  /** Original user phrase used for multi-word synonym matching (e.g. "toko kelontong", "guru sd"). */
  rawPhrase?: string;
  isCodeLookup: boolean;
  explicitCommand?: "/kbli" | "/kbji";
}

const DATA_QUERY_GUARD_RE =
  /\b(?:data|tabel|publikasi|brs|berita resmi statistik|infografis|jumlah|persentase|angka|tren|grafik|inflasi|pdrb|kemiskinan|pengangguran|tpt|tpak|ipm)\b/i;

const FILLER_WORDS_RE =
  /\b(?:apa(?:kah)?|berapa|tolong|bantu|cari(?:kan)?|sebutkan|tampilkan|lihat|cek|tanya|mau|ingin|minta|dong|ya|yg|yang|cocok|sesuai|tepat|masuk|termasuk|tergolong|golongan|kategori|kelompok|nomor|no|kode(?:nya)?|kbli(?:\s*20(?:20|25))?|kbji(?:\s*20(?:14|26))?|untuk|buat|bagi|dari|pada|di|ke|adalah|itu|ini|suatu|sebuah|seorang|jenis|bidang|lapangan|usaha|bisnis|toko|jasa|aktivitas|kegiatan|pekerjaan|profesi|jabatan|kerja|bekerja)\b/gi;

// Phrase-level synonym bridges verified against data/ontology/bps-ontology.sqlite
const KBLI_SYNONYMS: ReadonlyArray<[RegExp, string[]]> = [
  [/\b(?:warung\s+makan|rumah\s+makan|restoran|resto|warteg|rumah\s+makan\s+padang|depot\s+makan|kuliner)\b/i, ["penyediaan makanan bangunan tetap", "penyediaan makanan bangunan tidak tetap"]],
  [/\b(?:kaki\s+lima|gerobak\s+makan|pk[l5])\b/i, ["penyediaan makanan bangunan tidak tetap"]],
  [/\b(?:kedai\s+kopi|warung\s+kopi|warkop|coffee\s*shop|kafe|cafe|kopi\s+susu)\b/i, ["rumah minum kafe", "kedai minuman"]],
  [/\b(?:minuman\s+keliling|es\s+keliling|gerobak\s+minuman)\b/i, ["penyediaan minuman keliling"]],
  [/\b(?:katering|catering|nasi\s+box|nasi\s+kotak)\b/i, ["jasa boga"]],
  [/\b(?:toko\s+kelontong|warung\s+sembako|sembako|warung\s+madura|klontong|warung)\b/i, ["perdagangan eceran berbagai macam barang selain swalayan"]],
  [/\b(?:minimarket|supermarket|swalayan|alfamart|indomaret|toserba)\b/i, ["perdagangan eceran berbagai macam barang sistem swalayan"]],
  [/\b(?:bengkel\s+motor|servis\s+motor|service\s+motor|tambal\s+ban\s+motor)\b/i, ["reparasi perawatan sepeda motor"]],
  [/\b(?:bengkel\s+mobil|servis\s+mobil|service\s+mobil|bengkel)\b/i, ["reparasi mobil", "reparasi perawatan sepeda motor"]],
  [/\b(?:cuci\s+mobil|salon\s+mobil|car\s*wash)\b/i, ["pencucian salon mobil"]],
  [/\b(?:laundry|penatu|binatu|cuci\s+baju|cuci\s+karpet)\b/i, ["pencucian pembersihan produk tekstil"]],
  [/\b(?:barber(?:shop)?|potong\s+rambut|cukur\s+rambut|pangkas)\b/i, ["pangkas rambut"]],
  [/\b(?:salon\s+kecantikan|salon|skincare|facial|perawatan\s+wajah)\b/i, ["perawatan kecantikan"]],
  [/\b(?:kos(?:-?kosan)?|kost|indekos|kontrakan|homestay|guest\s*house)\b/i, ["homestay", "akomodasi jangka pendek"]],
  [/\b(?:apotek|apotik|toko\s+obat)\b/i, ["sediaan farmasi apotek"]],
  [/\b(?:toko\s+roti|bakery|kue\s+basah|kue\s+kering|toko\s+kue)\b/i, ["perdagangan eceran roti kue"]],
  [/\b(?:percetakan|digital\s+printing|sablon)\b/i, ["pencetakan umum", "pencetakan khusus"]],
  [/\b(?:fotokopi|foto\s+kopi|copy\s+center|atk)\b/i, ["administrasi kantor penunjang kantor"]],
  [/\b(?:vermak|permak|jahit|penjahit|tailor)\b/i, ["vermak pakaian", "penjahitan pakaian"]],
  [/\b(?:service\s+hp|servis\s+hp|reparasi\s+hp|konter\s+hp)\b/i, ["reparasi peralatan komunikasi"]],
  [/\b(?:service\s+laptop|servis\s+laptop|servis\s+komputer|reparasi\s+komputer)\b/i, ["reparasi komputer"]],
  [/\b(?:service\s+ac|servis\s+ac|service\s+tv|reparasi\s+elektronik)\b/i, ["reparasi elektronik konsumen"]],
  [/\b(?:cuci\s+sepatu|reparasi\s+sepatu|sol\s+sepatu)\b/i, ["reparasi alas kaki"]],
];

const KBJI_SYNONYMS: ReadonlyArray<[RegExp, string[]]> = [
  [/\b(?:guru\s+sd|pengajar\s+sd|wali\s+kelas\s+sd)\b/i, ["guru sekolah dasar"]],
  [/\b(?:guru\s+smp|pengajar\s+smp)\b/i, ["guru sekolah menengah pertama"]],
  [/\b(?:guru\s+sma|guru\s+smk|guru\s+ma|pengajar\s+sma)\b/i, ["guru sekolah menengah"]],
  [/\b(?:guru\s+tk|guru\s+paud|guru\s+ra)\b/i, ["guru pendidikan anak usia dini", "guru taman kanak"]],
  [/\b(?:supir|sopir|driver)\s+truk\b/i, ["pengemudi truk"]],
  [/\b(?:supir|sopir|driver)\s+(?:taksi|taxi|online|grab|gojek)\b/i, ["pengemudi taksi", "pengemudi mobil"]],
  [/\b(?:supir|sopir|driver)\s+bus\b/i, ["pengemudi bus"]],
  [/\b(?:supir|sopir|driver)\b/i, ["pengemudi mobil", "pengemudi truk"]],
  [/\b(?:ojol|ojek(?:\s+online)?|kurir\s+motor|pengantar\s+makanan)\b/i, ["pengemudi sepeda motor"]],
  [/\b(?:koki|chef|juru\s+masak)\b/i, ["juru masak"]],
  [/\b(?:satpam|security|penjaga\s+malam|hansip)\b/i, ["petugas keamanan", "penjaga keamanan"]],
  [/\b(?:montir|mekanik)\s+motor\b/i, ["mekanik reparasi sepeda motor"]],
  [/\b(?:montir|mekanik)\s+mobil\b/i, ["mekanik reparasi mobil"]],
  [/\b(?:montir|mekanik)\b/i, ["mekanik reparasi mobil", "mekanik reparasi sepeda motor"]],
  [/\b(?:software\s+engineer|developer|web\s+dev(?:eloper)?|coder|coding|programer|programmer)\b/i, ["pemrogram perangkat lunak", "pengembang perangkat lunak"]],
  [/\b(?:content\s+creator|kreator\s+konten|youtuber|tiktoker)\b/i, ["pembuat konten"]],
  [/\b(?:staf?\s+admin(?:istrasi)?|admin(?:\s+kantor)?|administrasi)\b/i, ["juru tulis", "administrasi"]],
  [/\b(?:tukang\s+pangkas|barber|capster|tukang\s+cukur)\b/i, ["pangkas rambut"]],
];

const CODE_ONLY_RE = /^(?:[A-V]|\d{1,5}|\d{4}\.\d{2})$/i;

function cleanCell(text: string): string {
  return text.replace(/\|/g, "/").replace(/\s+/g, " ").trim();
}

function stripFillerWords(text: string): string {
  return text
    .replace(/[?!.,;:"'()[\]]+/g, " ")
    .replace(FILLER_WORDS_RE, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Detects user queries asking for KBLI 2025 business codes or KBJI 2026 occupation codes
 * (either by code lookup or by natural-language business/job description).
 */
export function parseClassificationChatIntent(raw: string): ClassificationChatIntent | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // 1. Slash commands: /kbli ... and /kbji ...
  const slashMatch = trimmed.match(/^\/(kbli|kbji)(?:\s+([\s\S]*))?$/i);
  if (slashMatch) {
    const cmd = slashMatch[1].toLowerCase() as "kbli" | "kbji";
    const scheme: ClassificationChatScheme = cmd === "kbli" ? "kbli2025" : "kbji2026";
    const rest = (slashMatch[2] ?? "").trim();
    const cleaned = stripFillerWords(rest);
    return {
      scheme,
      query: CODE_ONLY_RE.test(rest) ? rest.toUpperCase() : cleaned || rest,
      rawPhrase: rest,
      isCodeLookup: CODE_ONLY_RE.test(rest),
      explicitCommand: `/${cmd}`,
    };
  }

  const hasExplicitKbli = /\bkbli(?:\s*20(?:20|25))?\b/i.test(trimmed);
  const hasExplicitKbji = /\bkbji(?:\s*20(?:14|26))?\b/i.test(trimmed);

  // Skip combined comparison or pure definition questions about both schemes
  if (hasExplicitKbli && hasExplicitKbji) return null;

  // 2. Explicit KBLI / KBJI mention
  if (hasExplicitKbli || hasExplicitKbji) {
    const scheme: ClassificationChatScheme = hasExplicitKbli ? "kbli2025" : "kbji2026";
    // Bare "apa itu KBLI" / "data berdasarkan KBLI 2025" should not be hijacked as a code search
    if (
      /\b(?:apa\s+itu|pengertian|definisi|beda(?:nya)?|perbedaan)\b/i.test(trimmed) &&
      !/\bkode\b/i.test(trimmed)
    ) {
      return null;
    }
    if (!/\bkode\b/i.test(trimmed) && DATA_QUERY_GUARD_RE.test(trimmed)) {
      return null;
    }

    const explicitCodeMatch =
      scheme === "kbli2025"
        ? trimmed.match(/\bkbli(?:\s*(?:2020|2025))?\s+(?:kategori\s+|kode\s+)?(?!20(?:20|25)\b)([A-V]|\d{2,5})\b/i)
        : trimmed.match(/\bkbji(?:\s*(?:2014|2026))?\s+(?:golongan\s+pokok\s+|kode\s+)?(?!20(?:14|26)\b)(\d{4}\.\d{2}|\d{1,4})\b/i);

    if (explicitCodeMatch) {
      return {
        scheme,
        query: explicitCodeMatch[1].toUpperCase(),
        isCodeLookup: true,
      };
    }

    const cleaned = stripFillerWords(trimmed);
    return {
      scheme,
      query: cleaned,
      rawPhrase: trimmed,
      isCodeLookup: false,
    };
  }

  // 3. Implicit natural-language code lookup (strictly requires "kode" + business/job noun)
  if (DATA_QUERY_GUARD_RE.test(trimmed) || /\b(?:19|20)\d{2}\b/.test(trimmed)) {
    return null;
  }

  const implicitJob = /\bkode\s+(?:untuk\s+)?(?:pekerjaan|profesi|jabatan|jenis\s+pekerjaan)\b/i.test(
    trimmed,
  );
  if (implicitJob) {
    const cleaned = stripFillerWords(trimmed);
    if (cleaned.length >= 2) {
      return { scheme: "kbji2026", query: cleaned, rawPhrase: trimmed, isCodeLookup: false };
    }
  }

  const implicitBusiness = /\bkode\s+(?:untuk\s+)?(?:bidang\s+usaha|jenis\s+usaha|kegiatan\s+usaha|usaha|bisnis)\b/i.test(
    trimmed,
  );
  if (implicitBusiness) {
    const cleaned = stripFillerWords(trimmed);
    if (cleaned.length >= 2) {
      return { scheme: "kbli2025", query: cleaned, rawPhrase: trimmed, isCodeLookup: false };
    }
  }

  return null;
}

function expandSearchQueries(
  scheme: ClassificationChatScheme,
  cleanedQuery: string,
  rawPhrase?: string,
): string[] {
  const queries: string[] = [];
  const seen = new Set<string>();
  const add = (q: string) => {
    const norm = q.trim().toLowerCase();
    if (norm.length >= 2 && !seen.has(norm)) {
      seen.add(norm);
      queries.push(q.trim());
    }
  };

  const matchTarget = rawPhrase ? `${rawPhrase} ${cleanedQuery}` : cleanedQuery;
  const synonyms = scheme === "kbli2025" ? KBLI_SYNONYMS : KBJI_SYNONYMS;
  for (const [pattern, targets] of synonyms) {
    if (pattern.test(matchTarget)) {
      for (const target of targets) add(target);
    }
  }
  add(cleanedQuery);
  return queries;
}

function parentHintFromDescription(description: string | null): string {
  if (!description) return "-";
  const match = description.match(/\(([^)]+)\)/);
  return match ? cleanCell(match[1]) : "-";
}

function formatTableRow(rec: ClassificationRecord): string {
  const label = cleanCell(sanitizeClassificationLabel(rec.label));
  const parent = parentHintFromDescription(rec.description);
  return `| \`${rec.code}\` | ${label} | ${parent} |`;
}

function buildUsageHelp(scheme: ClassificationChatScheme): string {
  if (scheme === "kbli2025") {
    return [
      "**Pencarian Kode KBLI 2025**",
      "Ketik nama usaha atau kode KBLI untuk mencari klasifikasi lapangan usaha BPS. Contoh:",
      "- `kode KBLI warung makan`\n- `kode KBLI kedai kopi`\n- `kode KBLI bengkel motor`\n- `KBLI 47112` atau `/kbli toko kelontong`",
    ].join("\n\n");
  }
  return [
    "**Pencarian Kode KBJI 2026**",
    "Ketik nama pekerjaan atau kode KBJI untuk mencari klasifikasi jabatan BPS. Contoh:",
    "- `kode KBJI guru SD`\n- `kode KBJI programmer`\n- `kode KBJI supir truk`\n- `KBJI 2341.01` atau `/kbji perawat`",
  ].join("\n\n");
}

/**
 * Answers KBLI 2025 business classification and KBJI 2026 occupation classification
 * lookups directly from the local SQLite BPS ontology store (<5 ms, zero API cost).
 */
export function answerClassificationLocally(
  rawMessage: string,
  memory?: ConversationWorkingMemory | null,
): AgentResponsePayload | undefined {
  const intent = parseClassificationChatIntent(rawMessage);
  if (!intent) return undefined;

  const schemeLabel = intent.scheme === "kbli2025" ? "KBLI 2025" : "KBJI 2026";
  const nextMemory: ConversationWorkingMemory = {
    ...(memory ? { ...memory } : {}),
    activeTopic: schemeLabel,
  };
  const wrap = (answer: string): AgentResponsePayload => ({
    answer,
    mode: "fallback",
    tables: [],
    charts: [],
    resources: [],
    sources: [],
    toolsCalled: ["resolve_bps_concept"],
    ...(intent.explicitCommand ? { activeSkill: intent.explicitCommand } : {}),
    workingMemory: nextMemory,
  });

  if (!intent.query) {
    return wrap(buildUsageHelp(intent.scheme));
  }

  // Exact or prefix code lookup
  if (intent.isCodeLookup) {
    const res = resolveBpsClassification(intent.query, {
      scheme: intent.scheme,
      limit: 8,
      includeHierarchy: true,
    });
    if (!res.storeAvailable) {
      return wrap(`Indeks ${schemeLabel} lokal sedang tidak tersedia.`);
    }
    if (res.exactMatch) {
      const m = res.exactMatch;
      const lines: string[] = [
        `**${schemeLabel} \`${m.code}\`: ${sanitizeClassificationLabel(m.label)}**`,
      ];
      const meta: string[] = [];
      if (m.level) meta.push(`- **Tingkat:** ${m.level}`);
      if (res.parent) {
        meta.push(`- **Induk:** \`${res.parent.code}\` (${sanitizeClassificationLabel(res.parent.label)})`);
      }
      if (m.correspondsTo && m.correspondsTo.length > 0) {
        meta.push(`- **Padanan edisi sebelumnya:** ${m.correspondsTo.join(", ")}`);
      }
      if (meta.length > 0) lines.push(meta.join("\n"));

      if (res.children.length > 0) {
        lines.push(
          `**Turunan (${res.children.length} teratas):**\n| Kode | Nama ${schemeLabel} | Kategori / Golongan |\n| --- | --- | --- |\n${res.children
            .slice(0, 8)
            .map(formatTableRow)
            .join("\n")}`,
        );
      }
      lines.push(`Sumber: Klasifikasi **${schemeLabel} BPS**.`);
      return wrap(lines.join("\n\n"));
    }

    if (res.matches.length > 0) {
      const leafDepth = intent.scheme === "kbli2025" ? 5 : 6;
      const ranked = [...res.matches].sort(
        (a, b) => Number(b.depth === leafDepth) - Number(a.depth === leafDepth),
      );
      return wrap(
        [
          `Ditemukan **${ranked.length}** kode **${schemeLabel}** dengan awalan \`${intent.query}\`:`,
          `| Kode | Nama ${schemeLabel} | Kategori / Golongan |\n| --- | --- | --- |\n${ranked
            .slice(0, 8)
            .map(formatTableRow)
            .join("\n")}`,
          `Sumber: Klasifikasi **${schemeLabel} BPS**.`,
        ].join("\n\n"),
      );
    }

    return wrap(
      `Kode **${schemeLabel}** \`${intent.query}\` tidak ditemukan. Coba periksa kembali angkanya atau cari berdasarkan nama ${
        intent.scheme === "kbli2025" ? "usaha" : "pekerjaan"
      } (misalnya: \`${intent.scheme === "kbli2025" ? "kode KBLI kedai kopi" : "kode KBJI guru SD"}\`).`,
    );
  }

  // Natural-language business / occupation search
  const leafDepth = intent.scheme === "kbli2025" ? 5 : 6;
  const searchQueries = expandSearchQueries(intent.scheme, intent.query, intent.rawPhrase);
  const collected: ClassificationRecord[] = [];
  const seenCodes = new Set<string>();
  let storeAvailable = true;

  for (const sq of searchQueries) {
    const res = resolveBpsClassification(sq, {
      scheme: intent.scheme,
      limit: 10,
      includeHierarchy: false,
    });
    if (!res.storeAvailable) {
      storeAvailable = false;
      break;
    }
    const leafMatches = res.matches.filter((m) => m.depth === leafDepth);
    const pool = leafMatches.length > 0 ? leafMatches : res.matches;
    for (const item of pool) {
      if (seenCodes.has(item.code)) continue;
      seenCodes.add(item.code);
      collected.push(item);
      if (collected.length >= 8) break;
    }
    if (collected.length >= 8) break;
  }

  if (!storeAvailable) {
    return wrap(`Indeks ${schemeLabel} lokal sedang tidak tersedia.`);
  }

  if (collected.length === 0) {
    return wrap(
      [
        `Belum ditemukan kode **${schemeLabel}** yang cocok untuk **"${intent.query}"**.`,
        intent.scheme === "kbli2025"
          ? "Coba gunakan istilah kegiatan usaha yang lebih spesifik, misalnya `perdagangan eceran makanan`, `reparasi sepeda motor`, `penyediaan makanan`, atau `jasa boga`."
          : "Coba gunakan nama pekerjaan yang lebih umum, misalnya `guru sekolah dasar`, `pengemudi truk`, `juru masak`, `petugas keamanan`, atau `perawat`.",
      ].join("\n\n"),
    );
  }

  const top = collected[0];
  const exampleCode = top.code;
  const kindLabel = intent.scheme === "kbli2025" ? "usaha" : "pekerjaan";

  return wrap(
    [
      `Rekomendasi kode **${schemeLabel}** untuk ${kindLabel} **"${intent.query}"**:`,
      `| Kode | Nama ${schemeLabel} | Kategori / Golongan |\n| --- | --- | --- |\n${collected
        .map(formatTableRow)
        .join("\n")}`,
      `Ketik **${schemeLabel.split(" ")[0]} ${exampleCode}** untuk melihat detail induk dan turunannya. Sumber: Klasifikasi **${schemeLabel} BPS**.`,
    ].join("\n\n"),
  );
}
