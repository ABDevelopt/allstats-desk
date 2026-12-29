/**
 * Structured comparison helpers for `/banding` and comparative BPS queries:
 * cleanly extracts comparison topic, explicit target year(s), and regions,
 * resolves matching columns/rows without numerical corruption, and builds
 * normalized side-by-side comparison tables and charts.
 */

import { inflationBasis, observationPeriod, subperiod } from "./comparison-period";
import { resolveAllLocalDomainsFromQuery } from "@/lib/bps/domain-resolver";
import type { OntologyResolutionResult } from "@/lib/bps/ontology";
import { formatRegionLabel } from "@/lib/bps/region-label";
import { extractQueryYearFilter } from "@/lib/bps/search-utils";
import { cleanBpsText, parseBpsNumericValue } from "@/lib/bps/text";
import type { AgentSourceCitation, BpsChartSeries, BpsDomain, BpsTableResult } from "@/lib/bps/types";

export interface ComparisonSpec {
  regions: Array<{ domain: BpsDomain; matchedTerm: string }>;
  explicitYears: number[];
  cleanTopic: string;
  searchKeywords: string[];
}

export interface ComparisonValueColumn {
  colIdx: number;
  header: string;
  matchedYear?: number;
}

export interface RegionComparisonEntry {
  domainId: string;
  region: string;
  title: string;
  period: string;
  basis?: string;
  citation?: AgentSourceCitation;
  rawVal: string | number | null;
  numVal: number;
  unit: string;
  url?: string;
}

const COMPARISON_NOISE_RE =
  /\b(?:(?:di)?bandi+ng(?:kan|an|in)?|perbandi+ngan|compare|comparison|compared|vs|versus|antara|dengan|serta|dan|di|pada|untuk|data|statistik|terbaru|terkini|tahun|thn|periode|bulan|seluruh)\b/gi;

const AGGREGATE_ROW_RE =
  /^(?:jumlah|total|indonesia|nasional|semua|keseluruhan|umum|rata[- ]rata|provinsi|kabupaten\/kota)\b/i;

const REGION_TITLE_PREFIX_RE =
  /^(?:provinsi|prov\.?|kabupaten|kab\.?|kota|daerah\s+istimewa|dki|di)\s+/i;

function normalizeMatchText(raw: string): string {
  return cleanBpsText(raw)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Extracts explicit years, mentioned BPS regions, and clean topic search keywords
 * from a comparative prompt such as `"/banding kemiskinan jawa barat dan jawa tengah tahun 2025"`.
 */
export function extractComparisonSpec(
  query: string,
  ontologyRes: OntologyResolutionResult,
  fallbackKeyword?: string,
): ComparisonSpec {
  const yearFilter = extractQueryYearFilter(query);
  const queryWithoutYears = yearFilter.cleanedQuery || query;
  const regions = resolveAllLocalDomainsFromQuery(queryWithoutYears, 4);

  let topicText = queryWithoutYears;
  for (const r of regions) {
    const escaped = r.matchedTerm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    topicText = topicText.replace(new RegExp(`\\b${escaped}\\b`, "gi"), " ");
  }

  const cleanTopic = topicText
    .replace(/\b(?:(?:yang\s+)?mana\s+(?:yang\s+)?lebih\s+(?:tinggi|rendah|besar|kecil|banyak|sedikit)|atau)\b/gi, " ")
    .replace(COMPARISON_NOISE_RE, " ")
    .replace(/(?:^|\s)\/(?=\s|$)|[?!,]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const resolvedTopic =
    cleanTopic.length >= 2
      ? cleanTopic
      : ontologyRes.activated && ontologyRes.expandedKeywords.length > 0
        ? ontologyRes.expandedKeywords[0]
        : fallbackKeyword || queryWithoutYears.trim();

  const kwCandidates: string[] = [];
  const pushUnique = (kw?: string) => {
    const cleaned = kw?.trim();
    if (!cleaned || cleaned.length < 2) return;
    if (!kwCandidates.some((k) => k.toLowerCase() === cleaned.toLowerCase())) {
      kwCandidates.push(cleaned);
    }
  };

  if (ontologyRes.activated && ontologyRes.expandedKeywords.length > 0) {
    // Prefer canonical BPS keyword alongside user's raw topic so Web API recall is maximal
    const lowerTopic = resolvedTopic.toLowerCase();
    const topicAlreadyCanonical = ontologyRes.expandedKeywords.some((k) =>
      lowerTopic.includes(k.toLowerCase()),
    );
    if (topicAlreadyCanonical) {
      pushUnique(resolvedTopic);
      for (const ek of ontologyRes.expandedKeywords) pushUnique(ek);
    } else {
      pushUnique(ontologyRes.expandedKeywords[0]);
      pushUnique(resolvedTopic);
      for (const ek of ontologyRes.expandedKeywords.slice(1)) pushUnique(ek);
    }
  } else {
    pushUnique(resolvedTopic);
    pushUnique(fallbackKeyword);
  }

  return {
    regions,
    explicitYears: yearFilter.explicitYears,
    cleanTopic: resolvedTopic,
    searchKeywords: kwCandidates.length > 0 ? kwCandidates : [resolvedTopic],
  };
}

function columnHasNumericData(
  rows: (string | number | null)[][],
  colIdx: number,
): boolean {
  for (const row of rows) {
    if (parseBpsNumericValue(row[colIdx]) !== null) return true;
  }
  return false;
}

/**
 * Selects value column(s) from table headers matching explicit target year(s) when
 * provided, or the rightmost numeric column when no year constraint was given.
 */
export function pickComparisonValueColumns(
  headers: string[],
  rows: (string | number | null)[][],
  explicitYears: number[],
): ComparisonValueColumn[] {
  if (headers.length < 2) return [];

  const candidateIndices: number[] = [];
  for (let i = 1; i < headers.length; i += 1) {
    if (rows.length === 0 || columnHasNumericData(rows, i)) {
      candidateIndices.push(i);
    }
  }
  if (candidateIndices.length === 0) return [];

  if (explicitYears.length > 0) {
    const picked: ComparisonValueColumn[] = [];
    for (const targetYear of explicitYears) {
      const yearStr = String(targetYear);
      const matchingCols = candidateIndices.filter((idx) =>
        new RegExp(`\\b${yearStr}\\b`).test(cleanBpsText(headers[idx] ?? "")),
      );
      if (matchingCols.length === 0) continue;

      // Prefer annual/total header for that year, otherwise rightmost sub-period (BPS lists chronologically)
      const annualCol = matchingCols.find((idx) =>
        /\b(?:tahunan|annual|tahun)\b/i.test(cleanBpsText(headers[idx] ?? "")) ||
        normalizeMatchText(headers[idx] ?? "") === yearStr,
      );
      const chosenIdx = annualCol ?? matchingCols[matchingCols.length - 1]!;
      picked.push({
        colIdx: chosenIdx,
        header: cleanBpsText(headers[chosenIdx] ?? "") || yearStr,
        matchedYear: targetYear,
      });
    }
    if (picked.length > 0) {
      return picked;
    }
    // Caller requested explicit years that do not exist in this table
    return [];
  }

  const latestIdx = candidateIndices[candidateIndices.length - 1]!;
  return [
    {
      colIdx: latestIdx,
      header: cleanBpsText(headers[latestIdx] ?? "") || "Terbaru",
    },
  ];
}

function buildRegionAliases(region: BpsDomain): string[] {
  const full = normalizeMatchText(region.domain_name);
  const stripped = full.replace(REGION_TITLE_PREFIX_RE, "").trim();
  const aliases = new Set<string>();
  if (full) aliases.add(full);
  if (stripped) aliases.add(stripped);
  if (region.domain_id === "0000") {
    aliases.add("indonesia");
    aliases.add("nasional");
    aliases.add("total");
    aliases.add("jumlah");
  }
  if (region.domain_id === "3100") {
    aliases.add("dki jakarta");
    aliases.add("jakarta");
  }
  if (region.domain_id === "3400") {
    aliases.add("di yogyakarta");
    aliases.add("yogyakarta");
  }
  return Array.from(aliases).filter((a) => a.length >= 3);
}

/**
 * Finds the best row representing `region` in a BPS statistical table.
 * When `allowGenericAggregate` is true (querying inside the region's own domain),
 * also accepts aggregate rows such as "Total" / "Jumlah" / single-row tables,
 * without falsely falling back to the first sub-regency row.
 */
export function findMatchingRowForRegion(
  rows: (string | number | null)[][],
  region: BpsDomain,
  allowGenericAggregate: boolean,
): (string | number | null)[] | null {
  if (rows.length === 0) return null;
  const aliases = buildRegionAliases(region);

  const getRowLabels = (row: (string | number | null)[]) =>
    [row[0], row[1]]
      .map((cell) => normalizeMatchText(String(cell ?? "")))
      .filter((s) => s.length > 0);

  // 1. Exact label match against region aliases
  for (const row of rows) {
    const labels = getRowLabels(row);
    for (const label of labels) {
      const strippedLabel = label.replace(REGION_TITLE_PREFIX_RE, "").trim();
      if (aliases.includes(label) || aliases.includes(strippedLabel)) {
        return row;
      }
    }
  }

  // 2. Prefix / whole-phrase match (e.g. "Provinsi Jawa Barat" or "Jawa Barat (Persen)")
  for (const row of rows) {
    const labels = getRowLabels(row);
    for (const label of labels) {
      for (const alias of aliases) {
        const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        if (new RegExp(`(?:^|\\s)${escaped}(?:\\s|$)`, "i").test(label)) {
          return row;
        }
      }
    }
  }

  if (!allowGenericAggregate) {
    return null;
  }

  // 3. Aggregate / total row when table breaks down by sub-regions inside the target domain
  for (const row of rows) {
    const labels = getRowLabels(row);
    if (labels.some((lbl) => AGGREGATE_ROW_RE.test(lbl))) {
      return row;
    }
  }

  // 4. Only accept rows[0] blindly if there is literally 1 data row in the table
  return rows.length === 1 ? rows[0]! : null;
}

/**
 * Attempts to extract all requested regions from a single comparative BPS table
 * (such as national domain `0000` "Menurut Provinsi") so all values share one
 * indicator, unit, and period.
 */
export function extractMultiRegionFromTable(
  table: BpsTableResult,
  regions: BpsDomain[],
  explicitYears: number[],
  topic = "",
): RegionComparisonEntry[] | null {
  if (regions.length < 2 || table.rows.length === 0 || table.headers.length < 2) {
    return null;
  }

  const candidates = regions.map(reg => {
    const row = findMatchingRowForRegion(table.rows, reg, false);
    return row ? regionObservations(table, reg, row, explicitYears) : [];
  });
  const selected = harmonizeRegionCandidates(candidates, topic);
  return selected.length === regions.length ? selected : null;
}

/** Keep older columns so a missing latest value can fall back to a common period. */
export function regionObservations(
  table: BpsTableResult,
  region: BpsDomain,
  row: (string | number | null)[],
  years: number[],
): RegionComparisonEntry[] {
  const entries: RegionComparisonEntry[] = [];
  for (let i = 1; i < table.headers.length; i++) {
    const rawVal = row[i] ?? null;
    const numVal = parseBpsNumericValue(rawVal);
    if (numVal === null) continue;
    const header = cleanBpsText(table.headers[i]);
    const period = observationPeriod(header, table.title);
    if (!period || (years.length && !years.includes(period.year))) continue;
    entries.push({
      domainId: region.domain_id,
      region: formatRegionLabel(region.domain_id, region.domain_name),
      title: table.title,
      period: period.label,
      basis: period.basis,
      rawVal, numVal,
      unit: table.unit?.trim() || "-",
      url: table.officialUrl,
    });
  }
  return entries;
}

/** Require one matching observation per requested region, including month and basis. */
export function harmonizeRegionCandidates(
  candidatesPerRegion: RegionComparisonEntry[][],
  topic = "",
): RegionComparisonEntry[] {
  if (candidatesPerRegion.length < 2) return [];
  const wantedBasis = inflationBasis(topic);
  const wantedPeriod = subperiod(topic)?.label;
  const groups = new Map<string, { order: number; entries: Map<number, RegionComparisonEntry> }>();
  candidatesPerRegion.forEach((candidates, index) => {
    for (const entry of candidates) {
      const period = observationPeriod(entry.period, entry.title);
      if (!period) continue;
      const basis = entry.basis || period.basis;
      if (wantedPeriod && !period.label.startsWith(wantedPeriod + " ")) continue;
      if (/\binflasi\b/i.test(topic) && !/\binflasi\b/i.test(entry.title)) continue;
      if (wantedBasis && wantedBasis !== basis) continue;
      const unit = entry.unit.toLowerCase().trim().replace(/^(?:persen|percent|per cent)$/, "%");
      if (/\binflasi\b/i.test(topic) && (!unit || unit === "-" || /^\d{4}$/.test(period.label))) continue;
      const key = [period.label, basis, unit].join("|");
      const group = groups.get(key) ?? { order: period.order, entries: new Map<number, RegionComparisonEntry>() };
      if (!group.entries.has(index)) group.entries.set(index, { ...entry, period: period.label, basis });
      groups.set(key, group);
    }
  });
  const best = [...groups.values()]
    .filter(g => g.entries.size === candidatesPerRegion.length)
    .sort((a,b) => b.order - a.order)[0];
  return best ? [...best.entries.values()] : [];
}

export function buildRegionComparisonArtifacts(
  topic: string,
  entries: RegionComparisonEntry[],
  explicitYears: number[],
): { table: BpsTableResult; chart: BpsChartSeries | null } {
  const cleanTopic = topic.trim() || "Indikator BPS";
  const yearSuffix = entries[0]?.period && !/^\d{4}$/.test(entries[0].period)
    ? " (" + [entries[0].period, entries[0].basis].filter(Boolean).join(", ") + ")"
    : explicitYears.length === 1
      ? ` (${explicitYears[0]})`
      : explicitYears.length > 1
        ? ` (${explicitYears[0]}-${explicitYears[explicitYears.length - 1]})`
        : "";
  const compUnit = entries.find((e) => e.unit && e.unit !== "-")?.unit ?? "";
  const uniquePeriods = Array.from(new Set(entries.map((e) => e.period).filter(Boolean)));
  const tableId = `banding-${Date.now()}`;

  const table: BpsTableResult = {
    id: tableId,
    title: `Perbandingan ${cleanTopic}: ${entries.map((e) => e.region).join(" vs ")}${yearSuffix}`,
    domain: entries[0]?.domainId || "0000",
    domainName: entries.map((e) => e.region).join(", "),
    source: "webapi",
    updatedAt: uniquePeriods.join(" / "),
    ...(compUnit ? { unit: compUnit } : {}),
    headers: ["Wilayah", "Indikator / Variabel", "Periode", "Nilai", "Satuan"],
    rows: entries.map((e) => [e.region, e.title, e.period, e.rawVal, e.unit]),
    ...(entries[0]?.url ? { officialUrl: entries[0].url } : {}),
  };

  const chartPoints = entries.map((e) => ({
    wilayah: e.region,
    nilai: e.numVal,
  }));

  const chart: BpsChartSeries | null =
    chartPoints.length >= 2
      ? {
          id: `chart-${tableId}`,
          title: table.title,
          ...(compUnit ? { unit: compUnit } : {}),
          xAxisKey: "wilayah",
          seriesKeys: [{ key: "nilai", label: cleanTopic }],
          data: chartPoints,
          chartType: "bar",
        }
      : null;

  return { table, chart };
}

export function buildPeriodComparisonArtifacts(
  topic: string,
  regionLabel: string,
  domainId: string,
  sourceTable: BpsTableResult,
  cols: ComparisonValueColumn[],
  row: (string | number | null)[],
): { table: BpsTableResult; chart: BpsChartSeries | null } | null {
  const points: Array<{
    period: string;
    rawVal: string | number | null;
    numVal: number;
  }> = [];

  for (const col of cols) {
    const rawVal = row[col.colIdx] ?? null;
    const numVal = parseBpsNumericValue(rawVal);
    if (numVal === null) continue;
    points.push({ period: col.header, rawVal, numVal });
  }

  if (points.length < 2) return null;

  const unit = sourceTable.unit?.trim() || "";
  const tableId = `banding-period-${Date.now()}`;
  const title = `Perbandingan ${topic} (${regionLabel}): ${points.map((p) => p.period).join(" vs ")}`;

  const table: BpsTableResult = {
    id: tableId,
    title,
    domain: domainId,
    domainName: regionLabel,
    source: "webapi",
    updatedAt: points.map((p) => p.period).join(" / "),
    ...(unit ? { unit } : {}),
    headers: ["Periode", "Nilai", "Satuan"],
    rows: points.map((p) => [p.period, p.rawVal, unit || "-"]),
    ...(sourceTable.officialUrl ? { officialUrl: sourceTable.officialUrl } : {}),
  };

  const chart: BpsChartSeries = {
    id: `chart-${tableId}`,
    title,
    ...(unit ? { unit } : {}),
    xAxisKey: "period",
    seriesKeys: [{ key: "nilai", label: `${topic} (${regionLabel})` }],
    data: points.map((p) => ({ period: p.period, nilai: p.numVal })),
    chartType: "bar",
  };

  return { table, chart };
}
