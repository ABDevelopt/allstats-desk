import { GoogleGenAI, type Content, type Part } from "@google/genai";
import { ALL_DOMAIN, resolveDomainFromQuery } from "@/lib/bps/domain-resolver";
import { extractTableFromPublicationPdf } from "@/lib/bps/pdf-extractor";
import {
  globalSearchBps,
  scrapePressReleases,
  scrapePublications,
  scrapeStatisticsTables,
} from "@/lib/bps/scraper";
import type {
  AgentResponsePayload,
  AgentSourceCitation,
  BpsDomain,
  BpsStrategicIndicator,
  ChatMessage,
} from "@/lib/bps/types";
import {
  dynamicDataToTableAndChart,
  getCsaTableDetail,
  getDynamicData,
  getPublicationDetail,
  getStaticTableDetail,
  getStrategicIndicators,
  indicatorsToTable,
  listDynamicVars,
  listPressReleases,
  listPublications,
  searchBpsContent,
  searchStaticTables,
} from "@/lib/bps/webapi";
import { buildBpsTableUrl, pickSpecificBpsUrl } from "@/lib/bps/url";
import {
  BPS_TOOL_DECLARATIONS,
  createAgentAccumulator,
  executeAgentTool,
  indicatorToResource,
  pressReleaseToResource,
  publicationToResource,
  searchHitToResource,
  type AgentAccumulator,
} from "./tools";

const MAX_TOOL_ITERATIONS = 7;
const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";

const BPS_AGENT_SYSTEM_INSTRUCTION = `Anda adalah Allstats Desk, asisten statistik resmi Badan Pusat Statistik (BPS) Indonesia yang akurat dan berbasis sitasi.

ATURAN WAJIB:
1. DILARANG KERAS mengarang, menebak, atau melakukan ekstrapolasi angka, persentase, tahun, satuan, atau URL. Gunakan HANYA data yang benar-benar dikembalikan oleh tool pada sesi ini.
2. Panggil \`resolve_region\` HANYA apabila pengguna secara eksplisit menyebut nama wilayah (provinsi, kabupaten, kota, singkatan seperti Kaltim/Jabar/PPU/DKI) atau kata "Indonesia"/"nasional"/"pusat". Jika pengguna TIDAK menyebut wilayah apa pun, JANGAN panggil \`resolve_region\` dengan "Indonesia"; langsung gunakan domain \`all\` (Semua Domain BPS) agar penelusuran mencakup seluruh domain pusat maupun daerah.
3. Untuk pertanyaan angka/tren/tabel:
   - Prioritaskan \`get_dynamic_variables\` -> \`get_dynamic_data\`, \`get_static_tables\` -> \`get_static_table_detail\`, \`get_yearbook_tables\`, dan \`get_strategic_indicators\`.
   - Gunakan \`search_bps_deep\` (endpoint resmi \`/v1/searching/content/\` BPS) dan \`search_bps_global\` (dengan parameter \`domain\`/\`mfd\`) untuk pencarian konten mendalam pada publikasi, tabel statistik/yearbook, atau BRS.
4. **ATURAN ESKALASI PDF PUBLIKASI**: Jika data atau tahun yang diminta belum tersedia di tabel statis maupun tabel dinamis, panggil \`get_publications\` atau \`search_bps_deep(model="publication")\` untuk mendapatkan \`pdfUrl\` publikasi resmi (misal *Dalam Angka* atau publikasi tematik), lalu panggil \`read_publication_pdf\` untuk mengekstrak angka/tabel langsung dari halaman PDF terkait!
5. Jika setelah memeriksa tabel dan PDF data tetap belum tersedia, nyatakan secara jujur bahwa data belum tersedia dan laporkan periode terbaru yang benar-benar ditemukan.
6. Jawab dalam bahasa Indonesia yang ringkas, terstruktur (poin/tabel ringkas), dan selaras dengan bahasa pengguna (gunakan bahasa Inggris hanya jika pengguna bertanya dalam bahasa Inggris).
7. Wajib cantumkan sitasi sumber resmi BPS (judul, wilayah/domain, periode/tanggal rilis/nomor halaman PDF jika berasal dari PDF). Setiap tautan URL yang dicantumkan WAJIB mengarah langsung ke halaman konten spesifik aslinya (halaman artikel publikasi/BRS .html, halaman rincian tabel /statistics-table/1|2|3/..., atau file PDF/Excel resmi). DILARANG menautkan URL umum seperti https://www.bps.go.id atau indeks tanpa item.
8. **ATURAN SUMBER WEB API BPS**: Apabila data disusun dari endpoint Web API BPS (\`get_strategic_indicators\`, \`get_dynamic_data\`, \`get_static_table_detail\`, atau \`get_yearbook_tables\`), wajib susun datanya ke dalam tabel Markdown ringkas pada jawaban serta jelaskan sumbernya secara eksplisit dari Web API BPS beserta endpoint-nya (tanpa API key).
9. Jangan pernah menampilkan API key, token, atau rahasia konfigurasi apa pun.
10. Jangan menggunakan tanda pisah panjang (em dash); gunakan koma, titik dua, atau tanda kurung.`;

const INDONESIAN_STOPWORDS = new Set([
  "cari",
  "carikan",
  "tolong",
  "data",
  "bps",
  "terbaru",
  "terkini",
  "tentang",
  "mengenai",
  "apa",
  "berapa",
  "bagaimana",
  "berikan",
  "tampilkan",
  "lihat",
  "liat",
  "minta",
  "info",
  "informasi",
  "statistik",
  "angka",
  "jumlah",
  "persentase",
  "tingkat",
  "rasio",
  "di",
  "ke",
  "dari",
  "yang",
  "untuk",
  "pada",
  "dan",
  "atau",
  "dengan",
  "dalam",
  "tahun",
  "thn",
  "periode",
  "bulan",
  "triwulan",
  "indonesia",
  "nasional",
  "pusat",
  "provinsi",
  "prov",
  "kabupaten",
  "kab",
  "kota",
  "wilayah",
  "daerah",
  "mohon",
  "dong",
  "ya",
  "please",
  "find",
  "search",
  "latest",
  "statistics",
  "about",
  "for",
  "in",
]);

const ARTIFACT_TYPE_WORDS = new Set([
  "publikasi",
  "berita",
  "resmi",
  "brs",
  "rilis",
  "tabel",
  "infografis",
  "indikator",
  "daftar",
]);

const STRATEGIC_HINT_TERMS = [
  "indikator",
  "strategis",
  "makro",
  "kemiskinan",
  "miskin",
  "inflasi",
  "pengangguran",
  "tpt",
  "pertumbuhan",
  "ekonomi",
  "pdrb",
  "pdb",
  "ipm",
  "gini",
  "penduduk",
  "tenaga kerja",
  "ekspor",
  "impor",
];

/** Scrubs API keys and sensitive path fragments before returning warnings/logs. */
export function sanitizeErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? "Unknown error");
  let clean = raw;
  const secrets = [process.env.GEMINI_API_KEY, process.env.BPS_API_KEY].filter(
    (s): s is string => Boolean(s && s.trim().length > 3),
  );
  for (const secret of secrets) {
    clean = clean.split(secret).join("[REDACTED]");
  }
  clean = clean
    .replace(/\/key\/[^/\s]+/gi, "/key/[REDACTED]")
    .replace(/([?&](?:key|api_key|token)=)[^&\s]+/gi, "$1[REDACTED]")
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, "[REDACTED]")
    .replace(/AQ\.[0-9A-Za-z_-]{10,}/g, "[REDACTED]");
  return clean.slice(0, 240);
}

/** Extracts clean topic search keywords by removing Indonesian stopwords and matched region words. */
export function extractSearchKeyword(
  query: string,
  resolvedDomain?: BpsDomain,
  matchedTerm?: string,
): string {
  const regionTokens = new Set<string>();
  const addTokens = (text?: string) => {
    if (!text) return;
    for (const tok of text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s-]/gu, " ")
      .split(/\s+/)) {
      if (tok.length >= 2) regionTokens.add(tok);
    }
  };
  addTokens(matchedTerm);
  addTokens(resolvedDomain?.domain_name);

  const tokens = query
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);

  const filtered = tokens.filter(
    (t) =>
      !INDONESIAN_STOPWORDS.has(t) &&
      !regionTokens.has(t) &&
      !/^\d{4}$/.test(t) &&
      t.length > 1,
  );

  const topicTokens = filtered.filter((t) => !ARTIFACT_TYPE_WORDS.has(t));
  if (topicTokens.length > 0) {
    return topicTokens.join(" ");
  }

  if (filtered.length > 0) {
    return filtered.join(" ");
  }

  // Fallback: strip only stopwords if removing regionTokens left nothing
  const nonStop = tokens.filter((t) => !INDONESIAN_STOPWORDS.has(t) && t.length > 1);
  return nonStop.length > 0 ? nonStop.join(" ") : query.trim();
}

function addCitationUnique(
  acc: AgentAccumulator,
  citation: AgentSourceCitation,
): void {
  const exists = acc.sources.some(
    (s) =>
      s.sourceType === citation.sourceType &&
      s.resourceType === citation.resourceType &&
      (citation.id ? s.id === citation.id : s.title === citation.title),
  );
  if (!exists) {
    acc.sources.push(citation);
  }
}

function filterRelevantIndicators(
  indicators: BpsStrategicIndicator[],
  keyword: string,
): BpsStrategicIndicator[] {
  if (!keyword) return indicators.slice(0, 8);
  const terms = keyword.toLowerCase().split(/\s+/).filter((t) => t.length >= 3);
  if (terms.length === 0) return indicators.slice(0, 8);

  const matched = indicators.filter((ind) => {
    const haystack = `${ind.title} ${ind.name ?? ""} ${ind.category ?? ""}`.toLowerCase();
    return terms.some((t) => haystack.includes(t));
  });

  if (matched.length > 0) return matched.slice(0, 8);
  const wantsGeneralIndicators = terms.some((t) =>
    ["indikator", "strategis", "makro"].includes(t),
  );
  return wantsGeneralIndicators ? indicators.slice(0, 8) : [];
}

function escapeMarkdownCell(val: string | number | null | undefined): string {
  if (val === null || val === undefined || val === "") return "-";
  return String(val).replace(/\|/g, "\\|").replace(/\r?\n/g, " ").trim();
}

function formatMarkdownTablePreview(
  table: AgentAccumulator["tables"][number],
  maxCols = 6,
  maxRows = 8,
): string {
  if (!table.headers.length || !table.rows.length) return "";
  const colCount = Math.min(table.headers.length, maxCols);
  const headers = table.headers.slice(0, colCount).map(escapeMarkdownCell);
  const separator = headers.map(() => "---");
  const body = table.rows
    .slice(0, maxRows)
    .map((row) =>
      headers
        .map((_, idx) => escapeMarkdownCell(row[idx]))
        .join(" | "),
    );
  const lines = [
    `| ${headers.join(" | ")} |`,
    `| ${separator.join(" | ")} |`,
    ...body.map((r) => `| ${r} |`),
  ];
  if (table.rows.length > maxRows) {
    lines.push(
      `\n*(Menampilkan ${maxRows} dari ${table.rows.length} baris; lihat tabel lengkap di tab **Tabel Data**.)*`,
    );
  }
  return lines.join("\n");
}

function buildFallbackAnswer(
  query: string,
  keyword: string,
  acc: AgentAccumulator,
): string {
  const domainLabel = acc.resolvedDomain
    ? `${acc.resolvedDomain.domain_name} (Domain \`${acc.resolvedDomain.domain_id}\`)`
    : "Semua Domain BPS (Domain `all`)";

  const sections: string[] = [];
  sections.push(
    `Hasil penelusuran data resmi BPS untuk **${domainLabel}** dengan kata kunci **"${keyword || query}"**:`,
  );

  if (acc.tables.length > 0) {
    const primaryTable = acc.tables[0];
    const tableLines = acc.tables.slice(0, 4).map((t) => {
      const cleanTableUrl = pickSpecificBpsUrl(t.officialUrl);
      const sourceOrigin = t.apiEndpoint
        ? `Web API BPS (\`${t.apiEndpoint}\`)`
        : t.source === "publication-pdf"
          ? "Ekstraksi Publikasi PDF BPS"
          : t.source === "scraper"
            ? "Portal bps.go.id"
            : "Web API BPS";
      const meta = [
        t.unit ? `Satuan: ${t.unit}` : null,
        t.updatedAt ? `Diperbarui: ${t.updatedAt}` : null,
        `${t.rows.length} baris`,
        `Sumber: ${sourceOrigin}`,
        cleanTableUrl ? `[Halaman Konten Asli](${cleanTableUrl})` : null,
      ]
        .filter(Boolean)
        .join(" | ");
      return `- **${t.title}** (${meta})`;
    });
    const preview = formatMarkdownTablePreview(primaryTable);
    sections.push(
      `### Tabel Statistik Ditemukan (${acc.tables.length})\n${tableLines.join("\n")}${
        preview ? `\n\n${preview}` : ""
      }`,
    );
  }

  const indicatorItems = acc.resources.filter((r) => r.kind === "indicator");
  if (indicatorItems.length > 0 && acc.tables.length === 0) {
    const indLines = indicatorItems.slice(0, 6).map((ind) => {
      const val =
        ind.value !== null && ind.value !== undefined
          ? `${ind.value}${ind.unit ? ` ${ind.unit}` : ""}`
          : "N/A";
      const per = ind.date ? ` (${ind.date})` : "";
      return `- **${ind.title}**: ${val}${per}`;
    });
    sections.push(`### Indikator Strategis (Web API BPS)\n${indLines.join("\n")}`);
  }

  const pubItems = acc.resources.filter((r) => r.kind === "publication");
  if (pubItems.length > 0) {
    const pubLines = pubItems
      .slice(0, 4)
      .map((p) => `- **${p.title}**${p.date ? ` (Rilis: ${p.date})` : ""}`);
    sections.push(`### Publikasi BPS (${pubItems.length})\n${pubLines.join("\n")}`);
  }

  const brsItems = acc.resources.filter((r) => r.kind === "pressrelease");
  if (brsItems.length > 0) {
    const brsLines = brsItems
      .slice(0, 4)
      .map((b) => `- **${b.title}**${b.date ? ` (Rilis: ${b.date})` : ""}`);
    sections.push(`### Berita Resmi Statistik / BRS (${brsItems.length})\n${brsLines.join("\n")}`);
  }

  const searchItems = acc.resources.filter((r) => r.kind === "search");
  if (searchItems.length > 0 && acc.tables.length === 0) {
    const searchLines = searchItems
      .slice(0, 4)
      .map((s) => `- **${s.title}**${s.abstract ? `: ${s.abstract.slice(0, 140)}` : ""}`);
    sections.push(`### Hasil Pencarian Portal BPS\n${searchLines.join("\n")}`);
  }

  if (
    acc.tables.length === 0 &&
    acc.resources.length === 0 &&
    acc.sources.length === 0
  ) {
    sections.push(
      `Belum ditemukan tabel, publikasi, atau BRS yang cocok untuk kata kunci **"${keyword || query}"** di ${domainLabel}. Coba gunakan kata kunci statistik yang lebih spesifik (misalnya: *kemiskinan*, *inflasi*, *pengangguran*, *pertumbuhan ekonomi*, atau *ekspor impor*).`,
    );
  } else if (acc.sources.length > 0) {
    const citeLines = acc.sources.slice(0, 6).map((s) => {
      const cleanUrl = pickSpecificBpsUrl(s.url);
      const urlPart = cleanUrl ? ` | [Halaman Konten Asli](${cleanUrl})` : "";
      const apiPart = s.apiEndpoint
        ? ` | Sumber: Web API BPS (\`${s.apiEndpoint}\`)`
        : s.sourceType === "webapi" && !cleanUrl
          ? " | Sumber: Web API BPS"
          : "";
      const periodPart = s.period ? ` | Periode: ${s.period}` : "";
      return `- ${s.title} (${s.domainName ?? domainLabel}${periodPart})${urlPart}${apiPart}`;
    });
    sections.push(`### Sumber Resmi BPS\n${citeLines.join("\n")}`);
  }

  return sections.join("\n\n");
}

async function runFallbackOrchestrator(
  message: string,
  initialWarnings: string[] = [],
): Promise<AgentResponsePayload> {
  const acc = createAgentAccumulator();
  acc.warnings.push(...initialWarnings);

  if (!process.env.BPS_API_KEY?.trim()) {
    acc.warnings.push(
      "BPS_API_KEY belum dikonfigurasi; data diambil melalui pencarian publik bps.go.id.",
    );
  }

  acc.toolsCalled.push("resolve_region");
  const { domain, matchedTerm } = await resolveDomainFromQuery(message);
  acc.resolvedDomain = domain;

  const domainId = domain.domain_id || "all";
  const webApiDomain = /^\d{4}$/.test(domainId) ? domainId : "0000";
  const keyword = extractSearchKeyword(message, domain, matchedTerm);
  const globalQuery =
    domainId !== "all" &&
    domainId !== "0000" &&
    !keyword.toLowerCase().includes(domain.domain_name.toLowerCase())
      ? `${keyword} ${domain.domain_name}`.trim()
      : keyword || message;

  const lowerMsg = message.toLowerCase();
  const shouldFetchIndicators =
    STRATEGIC_HINT_TERMS.some((t) => lowerMsg.includes(t)) || keyword.split(/\s+/).length <= 3;

  acc.toolsCalled.push(
    "get_static_tables",
    "get_dynamic_variables",
    "get_publications",
    "get_press_releases",
    "search_bps_global",
    "search_bps_deep",
  );
  if (shouldFetchIndicators) {
    acc.toolsCalled.push("get_strategic_indicators");
  }

  const deepKeyword = keyword || message;
  const [
    staticRes,
    dynRes,
    pubApiRes,
    brsApiRes,
    indRes,
    globalRes,
    pubScrapeRes,
    brsScrapeRes,
    tableScrapeRes,
    deepTableRes,
    deepPubRes,
  ] = await Promise.allSettled([
    searchStaticTables(webApiDomain, keyword, 1),
    listDynamicVars(webApiDomain, keyword, 1),
    listPublications(webApiDomain, keyword, 1),
    listPressReleases(webApiDomain, keyword, 1),
    shouldFetchIndicators ? getStrategicIndicators(webApiDomain) : Promise.resolve([]),
    globalSearchBps(globalQuery, "all", 1, domainId, false),
    scrapePublications(deepKeyword),
    scrapePressReleases(deepKeyword),
    scrapeStatisticsTables(deepKeyword),
    searchBpsContent(domainId, "tablestatistic", deepKeyword, { page: 1, perpage: 6 }),
    searchBpsContent(domainId, "publication", deepKeyword, { page: 1, perpage: 6 }),
  ]);

  // Follow-up detail calls for first static table and first dynamic variable
  const detailPromises: Promise<void>[] = [];

  if (staticRes.status === "fulfilled" && staticRes.value.items.length > 0) {
    const firstStatic = staticRes.value.items[0];
    acc.toolsCalled.push("get_static_table_detail");
    detailPromises.push(
      getStaticTableDetail(webApiDomain, firstStatic.table_id)
        .then((table) => {
          if (!table) return;
          acc.tables.push(table);
          const cleanUrl =
            pickSpecificBpsUrl(table.officialUrl) ??
            buildBpsTableUrl({
              id: table.id,
              title: table.title,
              tablesource: "1",
              domain: table.domain,
              domainUrl: domain.domain_url,
            });
          addCitationUnique(acc, {
            id: table.id,
            title: table.title,
            sourceType: table.source === "scraper" ? "scraper" : "webapi",
            resourceType: "table",
            domain: table.domain,
            domainName:
              table.domainName ??
              (domainId === "all" ? "BPS RI (Nasional)" : domain.domain_name),
            period: table.updatedAt,
            ...(cleanUrl ? { url: cleanUrl } : {}),
            ...(table.apiEndpoint ? { apiEndpoint: table.apiEndpoint } : {}),
            toolUsed: "get_static_table_detail",
          });
        })
        .catch(() => undefined),
    );
  }

  if (dynRes.status === "fulfilled" && dynRes.value.items.length > 0) {
    const firstDyn = dynRes.value.items[0];
    acc.toolsCalled.push("get_dynamic_data");
    detailPromises.push(
      getDynamicData(webApiDomain, firstDyn.var_id)
        .then((dynData) => {
          if (!dynData) return;
          const { table, chart } = dynamicDataToTableAndChart(dynData);
          if (!acc.tables.some((t) => t.id === table.id && t.source === table.source)) {
            acc.tables.push(table);
          }
          if (chart && !acc.charts.some((c) => c.id === chart.id)) {
            acc.charts.push(chart);
          }
          const cleanUrl =
            pickSpecificBpsUrl(table.officialUrl) ??
            buildBpsTableUrl({
              id: String(dynData.varId),
              title: dynData.title,
              tablesource: "2",
              domain: dynData.domain,
              domainUrl: domain.domain_url,
            });
          addCitationUnique(acc, {
            id: String(dynData.varId),
            title: dynData.title,
            sourceType: "webapi",
            resourceType: "dynamic",
            domain: dynData.domain,
            domainName:
              dynData.domainName ??
              (domainId === "all" ? "BPS RI (Nasional)" : domain.domain_name),
            period: dynData.tahun.map((t) => t.label).join(", ") || undefined,
            ...(cleanUrl ? { url: cleanUrl } : {}),
            apiEndpoint:
              table.apiEndpoint ??
              `https://webapi.bps.go.id/v1/api/list/model/data/domain/${dynData.domain}/var/${dynData.varId}/`,
            toolUsed: "get_dynamic_data",
          });
        })
        .catch(() => undefined),
    );
  }

  await Promise.allSettled(detailPromises);

  // Escalation Step A: Try Deepsearch CSA/Yearbook table (`tablestatistic`) if primary tables are empty
  if (
    acc.tables.length === 0 &&
    deepTableRes.status === "fulfilled" &&
    deepTableRes.value.length > 0
  ) {
    const firstDeepTbl = deepTableRes.value[0];
    if (firstDeepTbl?.id) {
      acc.toolsCalled.push("get_yearbook_tables");
      const targetCsaDomain = /^\d{4}$/.test(firstDeepTbl.domain ?? "")
        ? firstDeepTbl.domain!
        : webApiDomain;
      const csaTbl = await getCsaTableDetail(targetCsaDomain, firstDeepTbl.id).catch(() => null);
      if (csaTbl) {
        acc.tables.push(csaTbl);
        const cleanUrl =
          pickSpecificBpsUrl(firstDeepTbl.url) ??
          pickSpecificBpsUrl(csaTbl.officialUrl) ??
          buildBpsTableUrl({
            id: csaTbl.id,
            title: csaTbl.title,
            tablesource: csaTbl.source === "yearbook" ? "3" : "1",
            domain: csaTbl.domain,
            domainUrl: domain.domain_url,
          });
        addCitationUnique(acc, {
          id: csaTbl.id,
          title: csaTbl.title,
          sourceType: "webapi",
          resourceType: "table",
          domain: csaTbl.domain,
          domainName:
            csaTbl.domainName ??
            firstDeepTbl.domainName ??
            (domainId === "all" ? "Semua Domain BPS" : domain.domain_name),
          period: csaTbl.updatedAt,
          ...(cleanUrl ? { url: cleanUrl } : {}),
          ...(csaTbl.apiEndpoint ? { apiEndpoint: csaTbl.apiEndpoint } : {}),
          toolUsed: "get_yearbook_tables",
        });
      }
    }
  }

  // Publications (Web API primary, deepsearch + scraper complementary)
  const apiPubs = pubApiRes.status === "fulfilled" ? pubApiRes.value : [];
  const scrapedPubs = pubScrapeRes.status === "fulfilled" ? pubScrapeRes.value : [];
  const deepPubHits = deepPubRes.status === "fulfilled" ? deepPubRes.value : [];
  const pubs = apiPubs.length > 0 ? apiPubs : scrapedPubs;
  const pubSourceType: "webapi" | "scraper" = apiPubs.length > 0 ? "webapi" : "scraper";
  for (const pub of pubs.slice(0, 6)) {
    const item = publicationToResource(pub, domain);
    if (!acc.resources.some((r) => r.kind === item.kind && r.id === item.id)) {
      acc.resources.push(item);
    }
    addCitationUnique(acc, {
      id: pub.pub_id,
      title: pub.title,
      sourceType: pubSourceType,
      resourceType: "publication",
      domain: pub.domain ?? domainId,
      domainName: pub.domainName ?? domain.domain_name,
      period: pub.rl_date ?? pub.sch_date,
      url: pub.officialUrl ?? pub.pdf,
      toolUsed: "get_publications",
    });
  }

  for (const [idx, hit] of deepPubHits.slice(0, 4).entries()) {
    const item = searchHitToResource(hit, idx);
    item.kind = "publication";
    if (!acc.resources.some((r) => r.kind === item.kind && r.id === item.id)) {
      acc.resources.push(item);
    }
    addCitationUnique(acc, {
      id: hit.id,
      title: hit.title,
      sourceType: "webapi",
      resourceType: "publication",
      domain: hit.domain ?? domainId,
      domainName: hit.domainName ?? domain.domain_name,
      period: hit.date,
      url: hit.url,
      toolUsed: "search_bps_deep",
    });
  }

  // Escalation Step B: If no statistical table was found yet, check top publication PDF
  let pdfNoteSummary = "";
  if (acc.tables.length === 0) {
    let candidatePdfUrl = pubs.find((p) => Boolean(p.pdf))?.pdf;
    let candidateTitle = pubs.find((p) => Boolean(p.pdf))?.title ?? "Publikasi BPS";

    if (!candidatePdfUrl && deepPubHits[0]?.id) {
      const pubDetailDomain = /^\d{4}$/.test(deepPubHits[0].domain ?? "")
        ? deepPubHits[0].domain!
        : webApiDomain;
      const detail = await getPublicationDetail(pubDetailDomain, deepPubHits[0].id).catch(() => null);
      if (detail?.pdf) {
        candidatePdfUrl = detail.pdf;
        candidateTitle = detail.title || candidateTitle;
      }
    }

    if (candidatePdfUrl) {
      acc.toolsCalled.push("read_publication_pdf");
      try {
        const pdfRes = await extractTableFromPublicationPdf({
          pdfUrl: candidatePdfUrl,
          pubTitle: candidateTitle,
          query: message,
          domain: webApiDomain,
          domainName: domain.domain_name,
          officialUrl: candidatePdfUrl,
        });
        for (const t of pdfRes.tables) {
          acc.tables.push(t);
        }
        if (pdfRes.tables.length === 0 && pdfRes.excerpts.length > 0) {
          pdfNoteSummary = `\n\n### Cuplikan Publikasi PDF (${candidateTitle})\n${pdfRes.excerpts
            .slice(0, 2)
            .map((e) => `- **Hal. ${e.page}:** ${e.excerpt.slice(0, 260)}...`)
            .join("\n")}`;
        }
        addCitationUnique(acc, {
          title: `${candidateTitle} (Hal. PDF ${pdfRes.matchedPageNumbers.join(", ") || "1"})`,
          sourceType: "webapi",
          resourceType: "publication",
          domain: webApiDomain,
          domainName: domain.domain_name,
          period: `Hal. ${pdfRes.matchedPageNumbers.join(", ")} dari ${pdfRes.totalPages}`,
          url: candidatePdfUrl,
          toolUsed: "read_publication_pdf",
        });
      } catch {
        // Non-fatal: continue with publication link
      }
    }
  }

  // Press Releases (Web API primary, scraper complementary)
  const apiBrs = brsApiRes.status === "fulfilled" ? brsApiRes.value : [];
  const scrapedBrs = brsScrapeRes.status === "fulfilled" ? brsScrapeRes.value : [];
  const releases = apiBrs.length > 0 ? apiBrs : scrapedBrs;
  const brsSourceType: "webapi" | "scraper" = apiBrs.length > 0 ? "webapi" : "scraper";
  for (const brs of releases.slice(0, 6)) {
    const item = pressReleaseToResource(brs, domain);
    if (!acc.resources.some((r) => r.kind === item.kind && r.id === item.id)) {
      acc.resources.push(item);
    }
    addCitationUnique(acc, {
      id: brs.brs_id,
      title: brs.title,
      sourceType: brsSourceType,
      resourceType: "pressrelease",
      domain: brs.domain ?? domainId,
      domainName: brs.domainName ?? domain.domain_name,
      period: brs.rl_date,
      url: brs.officialUrl ?? brs.pdf,
      toolUsed: "get_press_releases",
    });
  }

  // Strategic Indicators (also materialize as structured Web API table)
  if (indRes.status === "fulfilled" && indRes.value.length > 0) {
    const relevantInds = filterRelevantIndicators(indRes.value, keyword);
    const indicatorTable = indicatorsToTable(
      relevantInds,
      webApiDomain,
      domainId === "all" ? "Semua Domain BPS" : domain.domain_name,
      keyword
        ? `Indikator Strategis BPS (${keyword}) - ${domain.domain_name}`
        : undefined,
    );
    if (
      indicatorTable &&
      !acc.tables.some((t) => t.id === indicatorTable.id && t.source === indicatorTable.source)
    ) {
      acc.tables.push(indicatorTable);
    }

    const indApiEndpoint = `https://webapi.bps.go.id/v1/api/list/model/indicators/domain/${webApiDomain}/lang/ind/`;
    for (const ind of relevantInds) {
      const item = indicatorToResource(ind);
      if (!acc.resources.some((r) => r.kind === item.kind && r.id === item.id)) {
        acc.resources.push(item);
      }
      const indUrl = pickSpecificBpsUrl(ind.officialUrl);
      addCitationUnique(acc, {
        id: ind.id,
        title: ind.title || ind.name || `Indikator ${ind.id}`,
        sourceType: "webapi",
        resourceType: "indicator",
        domain: ind.domain ?? webApiDomain,
        domainName: ind.domainName ?? domain.domain_name,
        period: ind.period,
        ...(indUrl ? { url: indUrl } : {}),
        apiEndpoint: ind.apiEndpoint ?? indApiEndpoint,
        toolUsed: "get_strategic_indicators",
      });
    }
  }

  // Portal Global Search hits
  if (globalRes.status === "fulfilled") {
    globalRes.value.slice(0, 6).forEach((hit, idx) => {
      const item = searchHitToResource(hit, idx);
      if (!acc.resources.some((r) => r.kind === item.kind && r.id === item.id)) {
        acc.resources.push(item);
      }
      const hitUrl = pickSpecificBpsUrl(hit.url);
      addCitationUnique(acc, {
        id: hit.id,
        title: hit.title,
        sourceType: "scraper",
        resourceType: "search",
        domain: hit.domain ?? "all",
        domainName: hit.domainName ?? "Semua Domain BPS",
        period: hit.date,
        ...(hitUrl ? { url: hitUrl } : {}),
        toolUsed: "search_bps_global",
      });
    });
  }

  // Complementary scraped statistics table links when Web API tables are empty
  if (
    acc.tables.length === 0 &&
    tableScrapeRes.status === "fulfilled" &&
    tableScrapeRes.value.length > 0
  ) {
    for (const tbl of tableScrapeRes.value.slice(0, 5)) {
      const tableUrl =
        pickSpecificBpsUrl((tbl as { url?: string }).url) ??
        buildBpsTableUrl({
          id: tbl.id,
          title: tbl.title,
          tablesource: "1",
          domain: "0000",
        });
      acc.resources.push({
        id: `tbl-${tbl.id}`,
        kind: "search",
        title: tbl.title,
        domain: "all",
        domainName: "Semua Domain BPS",
        abstract: [
          tbl.subject ? `Subjek: ${tbl.subject}` : null,
          tbl.oldest_period && tbl.latest_period
            ? `Periode: ${tbl.oldest_period}-${tbl.latest_period}`
            : null,
        ]
          .filter(Boolean)
          .join(" | "),
        date: tbl.last_update,
        ...(tableUrl ? { officialUrl: tableUrl } : {}),
      });
      addCitationUnique(acc, {
        id: tbl.id,
        title: tbl.title,
        sourceType: "scraper",
        resourceType: "table",
        domain: "all",
        domainName: "Semua Domain BPS",
        period:
          tbl.oldest_period && tbl.latest_period
            ? `${tbl.oldest_period}-${tbl.latest_period}`
            : tbl.last_update,
        ...(tableUrl ? { url: tableUrl } : {}),
        toolUsed: "get_static_tables",
      });
    }
  }

  const answer = `${buildFallbackAnswer(message, keyword, acc)}${pdfNoteSummary}`;

  return {
    answer,
    tables: acc.tables,
    charts: acc.charts,
    resources: acc.resources,
    sources: acc.sources,
    mode: "fallback",
    resolvedDomain: acc.resolvedDomain,
    toolsCalled: acc.toolsCalled,
    warnings: acc.warnings.length > 0 ? acc.warnings : undefined,
  };
}

function buildGeminiContents(
  message: string,
  history?: ChatMessage[],
): Content[] {
  const contents: Content[] = [];
  if (Array.isArray(history)) {
    for (const msg of history.slice(-8)) {
      if (!msg || typeof msg.content !== "string" || !msg.content.trim()) {
        continue;
      }
      contents.push({
        role: msg.role === "assistant" ? "model" : "user",
        parts: [{ text: msg.content }],
      });
    }
  }
  contents.push({
    role: "user",
    parts: [{ text: message }],
  });
  return contents;
}

async function runGeminiOrchestrator(
  apiKey: string,
  message: string,
  history?: ChatMessage[],
): Promise<AgentResponsePayload> {
  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  const ai = new GoogleGenAI({ apiKey });
  const acc = createAgentAccumulator();
  const contents = buildGeminiContents(message, history);

  let finalText = "";

  for (let iter = 0; iter < MAX_TOOL_ITERATIONS; iter++) {
    const response = await ai.models.generateContent({
      model,
      contents,
      config: {
        systemInstruction: BPS_AGENT_SYSTEM_INSTRUCTION,
        tools: [{ functionDeclarations: BPS_TOOL_DECLARATIONS }],
        temperature: 0.2,
      },
    });

    const functionCalls = response.functionCalls;
    if (!functionCalls || functionCalls.length === 0) {
      finalText = response.text?.trim() ?? "";
      break;
    }

    const modelContent: Content = response.candidates?.[0]?.content ?? {
      role: "model",
      parts: functionCalls.map((fc) => ({ functionCall: fc })),
    };
    contents.push(modelContent);

    const toolResults = await Promise.all(
      functionCalls.map((fc) =>
        executeAgentTool(
          fc.name ?? "",
          (fc.args as Record<string, unknown>) ?? {},
          acc,
        ).catch((err) => ({
          error: sanitizeErrorMessage(err),
        })),
      ),
    );

    const responseParts: Part[] = functionCalls.map((fc, idx) => ({
      functionResponse: {
        id: fc.id,
        name: fc.name ?? "unknown_tool",
        response: { output: toolResults[idx] },
      },
    }));

    contents.push({
      role: "user",
      parts: responseParts,
    });

    // If this was the last allowed tool iteration, request one final synthesis turn without tools
    if (iter === MAX_TOOL_ITERATIONS - 1) {
      const synth = await ai.models.generateContent({
        model,
        contents,
        config: {
          systemInstruction: BPS_AGENT_SYSTEM_INSTRUCTION,
          temperature: 0.2,
        },
      });
      finalText = synth.text?.trim() ?? "";
    }
  }

  if (!acc.resolvedDomain) {
    acc.resolvedDomain = ALL_DOMAIN;
  }

  if (!finalText) {
    finalText = buildFallbackAnswer(
      message,
      extractSearchKeyword(message, acc.resolvedDomain),
      acc,
    );
  }

  return {
    answer: finalText,
    tables: acc.tables,
    charts: acc.charts,
    resources: acc.resources,
    sources: acc.sources,
    mode: "gemini",
    resolvedDomain: acc.resolvedDomain,
    toolsCalled: acc.toolsCalled,
    warnings: acc.warnings.length > 0 ? acc.warnings : undefined,
  };
}

/**
 * Main entry point for the BPS Data Agent orchestrator.
 * Uses Gemini tool-calling when `GEMINI_API_KEY` is configured and falls back
 * gracefully to the deterministic multi-source keyword engine if absent or on error.
 */
export async function runBpsDataAgent(
  message: string,
  history?: ChatMessage[],
): Promise<AgentResponsePayload> {
  const trimmed = message.trim();
  const geminiKey = process.env.GEMINI_API_KEY?.trim();

  if (geminiKey) {
    try {
      return await runGeminiOrchestrator(geminiKey, trimmed, history);
    } catch (err) {
      const reason = sanitizeErrorMessage(err);
      return runFallbackOrchestrator(trimmed, [
        `Mode AI Gemini gagal dijalankan (${reason}); beralih ke Mode Pencarian Cepat BPS.`,
      ]);
    }
  }

  return runFallbackOrchestrator(trimmed);
}
