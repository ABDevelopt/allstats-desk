/**
 * Structured comparison helpers for `/banding` and comparative BPS queries:
 * cleanly extracts comparison topic, explicit target year(s), and regions,
 * resolves matching columns/rows without numerical corruption, and builds
 * normalized side-by-side comparison tables and charts.
 */

import { resolveAllLocalDomainsFromQuery } from "@/lib/bps/domain-resolver";
import type { OntologyResolutionResult } from "@/lib/bps/ontology";
import { formatRegionLabel } from "@/lib/bps/region-label";
import { extractQueryYearFilter } from "@/lib/bps/search-utils";
import { cleanBpsText, parseBpsNumericValue } from "@/lib/bps/text";
import type { BpsChartSeries, BpsDomain, BpsTableResult } from "@/lib/bps/types";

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
  rawVal: string | number | null;
  numVal: number;
  unit: string;
  url?: string;
}

const COMPARISON_NOISE_RE =
  /\b(?:bandingkan|banding|perbandingan|compare|comparison|vs|versus|antara|dengan|serta|dan|di|pada|untuk|data|statistik|terbaru|terkini|tahun|thn|periode|bulan|seluruh)\b/gi;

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
    .replace(COMPARISON_NOISE_RE, " ")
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
): RegionComparisonEntry[] | null {
  if (regions.length < 2 || table.rows.length === 0 || table.headers.length < 2) {
    return null;
  }

  const cols = pickComparisonValueColumns(table.headers, table.rows, explicitYears);
  if (cols.length === 0) return null;

  // Use the target period column (or latest matched year if multiple years were mentioned alongside regions)
  const targetCol = cols[cols.length - 1]!;
  const entries: RegionComparisonEntry[] = [];

  for (const reg of regions) {
    const row = findMatchingRowForRegion(table.rows, reg, false);
    if (!row) return null;

    const rawVal = row[targetCol.colIdx] ?? null;
    const numVal = parseBpsNumericValue(rawVal);
    if (numVal === null) return null;

    entries.push({
      domainId: reg.domain_id,
      region: formatRegionLabel(reg.domain_id, reg.domain_name),
      title: table.title,
      period: targetCol.header || table.updatedAt || "Terbaru",
      rawVal,
      numVal,
      unit: table.unit?.trim() || "-",
      url: table.officialUrl,
    });
  }

  return entries.length >= 2 ? entries : null;
}

/**
 * Picks a consistent subset of candidate entries across regions by preferring matching units
 * (e.g. both in `%` rather than mixing `%` with `Ribu Jiwa`).
 */
export function harmonizeRegionCandidates(
  candidatesPerRegion: RegionComparisonEntry[][],
): RegionComparisonEntry[] {
  const nonEmpty = candidatesPerRegion.filter((list) => list.length > 0);
  if (nonEmpty.length < 2) return nonEmpty.map((l) => l[0]).filter(Boolean);

  // Score every unit across regions to find the unit shared by the most regions
  const unitCoverage = new Map<string, number>();
  for (const list of nonEmpty) {
    const seenInReg = new Set<string>();
    for (const item of list) {
      const unitKey = item.unit.toLowerCase().trim();
      if (unitKey && unitKey !== "-" && !seenInReg.has(unitKey)) {
        seenInReg.add(unitKey);
        unitCoverage.set(unitKey, (unitCoverage.get(unitKey) ?? 0) + 1);
      }
    }
  }

  let bestUnit: string | null = null;
  let bestCount = 0;
  for (const [unit, count] of unitCoverage.entries()) {
    if (count > bestCount) {
      bestCount = count;
      bestUnit = unit;
    }
  }

  return nonEmpty.map((list) => {
    if (bestUnit && bestCount >= 2) {
      const matched = list.find((c) => c.unit.toLowerCase().trim() === bestUnit);
      if (matched) return matched;
    }
    return list[0]!;
  });
}

export function buildRegionComparisonArtifacts(
  topic: string,
  entries: RegionComparisonEntry[],
  explicitYears: number[],
): { table: BpsTableResult; chart: BpsChartSeries | null } {
  const cleanTopic = topic.trim() || "Indikator BPS";
  const yearSuffix =
    explicitYears.length === 1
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
