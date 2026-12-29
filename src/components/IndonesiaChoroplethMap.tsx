"use client";

import { useEffect, useId, useMemo, useState } from "react";
import {
  INDONESIA_MAP_VIEWBOX,
  INDONESIA_PROVINCE_PATHS,
} from "@/lib/bps/indonesia-map-paths";
import { cleanBpsText, parseBpsNumericValue } from "@/lib/bps/text";
import type { BpsTableResult } from "@/lib/bps/types";
import { FOCUS } from "@/lib/ui/styles";
import { formatAxisTickValue } from "./TrendChart.helpers";

export interface ProvinceTileDef {
  code: string;
  abbr: string;
  name: string;
  aliases: string[];
  col: number;
  row: number;
}

/**
 * All 38 official BPS provinces arranged in an archipelago spatial grid
 * (West-to-East, North-to-South across Sumatra, Jawa, Kalimantan, Sulawesi,
 * Bali-Nusa Tenggara, Maluku, and Papua).
 */
export const INDONESIA_PROVINCE_TILES: ProvinceTileDef[] = [
  // Sumatra (Cols 0-2)
  { code: "11", abbr: "ACH", name: "Aceh", aliases: ["aceh", "nad", "nanggroe aceh darussalam", "nangroe aceh darussalam"], col: 0, row: 0 },
  { code: "12", abbr: "SMU", name: "Sumatera Utara", aliases: ["sumatera utara", "sumatra utara", "sumut"], col: 0, row: 1 },
  { code: "13", abbr: "SMB", name: "Sumatera Barat", aliases: ["sumatera barat", "sumatra barat", "sumbar"], col: 0, row: 2 },
  { code: "14", abbr: "RIU", name: "Riau", aliases: ["riau"], col: 1, row: 1 },
  { code: "21", abbr: "KRI", name: "Kepulauan Riau", aliases: ["kepulauan riau", "kep riau", "kepri"], col: 2, row: 1 },
  { code: "15", abbr: "JMB", name: "Jambi", aliases: ["jambi"], col: 1, row: 2 },
  { code: "17", abbr: "BKL", name: "Bengkulu", aliases: ["bengkulu"], col: 0, row: 3 },
  { code: "16", abbr: "SMS", name: "Sumatera Selatan", aliases: ["sumatera selatan", "sumatra selatan", "sumsel"], col: 1, row: 3 },
  { code: "19", abbr: "BBL", name: "Kep. Bangka Belitung", aliases: ["kepulauan bangka belitung", "kep bangka belitung", "kepulauan babel", "kep babel", "bangka belitung", "babel"], col: 2, row: 2 },
  { code: "18", abbr: "LPG", name: "Lampung", aliases: ["lampung"], col: 1, row: 4 },

  // Jawa (Cols 2-5, Rows 4-6)
  { code: "36", abbr: "BTN", name: "Banten", aliases: ["banten"], col: 2, row: 4 },
  { code: "31", abbr: "DKI", name: "DKI Jakarta", aliases: ["dki jakarta", "d k i jakarta", "jakarta"], col: 3, row: 4 },
  { code: "32", abbr: "JBR", name: "Jawa Barat", aliases: ["jawa barat", "jabar"], col: 3, row: 5 },
  { code: "33", abbr: "JTG", name: "Jawa Tengah", aliases: ["jawa tengah", "jateng"], col: 4, row: 5 },
  { code: "34", abbr: "DIY", name: "DI Yogyakarta", aliases: ["di yogyakarta", "d i yogyakarta", "yogyakarta", "diy"], col: 4, row: 6 },
  { code: "35", abbr: "JTM", name: "Jawa Timur", aliases: ["jawa timur", "jatim"], col: 5, row: 5 },

  // Bali & Nusa Tenggara (Cols 6-8, Row 5)
  { code: "51", abbr: "BAL", name: "Bali", aliases: ["bali"], col: 6, row: 5 },
  { code: "52", abbr: "NTB", name: "Nusa Tenggara Barat", aliases: ["nusa tenggara barat", "ntb"], col: 7, row: 5 },
  { code: "53", abbr: "NTT", name: "Nusa Tenggara Timur", aliases: ["nusa tenggara timur", "ntt"], col: 8, row: 5 },

  // Kalimantan (Cols 4-6, Rows 1-3)
  { code: "65", abbr: "KLU", name: "Kalimantan Utara", aliases: ["kalimantan utara", "kaltara"], col: 5, row: 1 },
  { code: "61", abbr: "KLB", name: "Kalimantan Barat", aliases: ["kalimantan barat", "kalbar"], col: 4, row: 2 },
  { code: "64", abbr: "KLT", name: "Kalimantan Timur", aliases: ["kalimantan timur", "kaltim"], col: 6, row: 2 },
  { code: "62", abbr: "KLG", name: "Kalimantan Tengah", aliases: ["kalimantan tengah", "kalteng"], col: 5, row: 2 },
  { code: "63", abbr: "KLS", name: "Kalimantan Selatan", aliases: ["kalimantan selatan", "kalsel"], col: 5, row: 3 },

  // Sulawesi (Cols 7-8, Rows 1-4)
  { code: "71", abbr: "SLU", name: "Sulawesi Utara", aliases: ["sulawesi utara", "sulut"], col: 8, row: 1 },
  { code: "75", abbr: "GTO", name: "Gorontalo", aliases: ["gorontalo"], col: 7, row: 1 },
  { code: "72", abbr: "SLT", name: "Sulawesi Tengah", aliases: ["sulawesi tengah", "sulteng"], col: 7, row: 2 },
  { code: "76", abbr: "SLB", name: "Sulawesi Barat", aliases: ["sulawesi barat", "sulbar"], col: 7, row: 3 },
  { code: "73", abbr: "SLS", name: "Sulawesi Selatan", aliases: ["sulawesi selatan", "sulsel"], col: 7, row: 4 },
  { code: "74", abbr: "SLG", name: "Sulawesi Tenggara", aliases: ["sulawesi tenggara", "sultra"], col: 8, row: 3 },

  // Maluku & Papua (Cols 9-12, Rows 1-3)
  { code: "82", abbr: "MLU", name: "Maluku Utara", aliases: ["maluku utara", "malut"], col: 9, row: 1 },
  { code: "81", abbr: "MLK", name: "Maluku", aliases: ["maluku"], col: 9, row: 3 },
  { code: "92", abbr: "PBD", name: "Papua Barat Daya", aliases: ["papua barat daya"], col: 10, row: 2 },
  { code: "91", abbr: "PPB", name: "Papua Barat", aliases: ["papua barat"], col: 10, row: 3 },
  { code: "94", abbr: "PPA", name: "Papua", aliases: ["papua"], col: 11, row: 2 },
  { code: "96", abbr: "PPT", name: "Papua Tengah", aliases: ["papua tengah"], col: 11, row: 3 },
  { code: "97", abbr: "PPP", name: "Papua Pegunungan", aliases: ["papua pegunungan"], col: 12, row: 2 },
  { code: "95", abbr: "PPS", name: "Papua Selatan", aliases: ["papua selatan"], col: 12, row: 3 },
];

const ALIAS_TO_CODE = new Map<string, string>();
for (const tile of INDONESIA_PROVINCE_TILES) {
  for (const alias of tile.aliases) {
    ALIAS_TO_CODE.set(alias, tile.code);
  }
}

const SUB_PROVINCIAL_PREFIX_RE =
  /^(?:kabupaten|kab\.?|kota(?:\s+adm\.?)?|kecamatan|kec\.?|desa|kelurahan|kel\.?|nagari)\b/i;

const AGGREGATE_LABEL_RE =
  /^(?:indonesia|seluruh indonesia|nasional|jumlah|total|rata rata|non provinsi)$/i;

function normalizeProvinceLabel(raw: string): string {
  const cleaned = cleanBpsText(raw).toLowerCase().trim();
  if (!cleaned || SUB_PROVINCIAL_PREFIX_RE.test(cleaned)) {
    return "";
  }
  return cleaned
    .replace(/^\d{2,4}\s*[-.:)]*\s*/, "")
    .replace(/\s*(?:\*+|\(\d+\)|\d+\))\s*$/g, "")
    .replace(/\b(?:provinsi|propinsi|prov\.?|prop\.?|daerah khusus ibukota|daerah istimewa)\b/gi, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Resolves a row label to an official 2-digit BPS province code (`11`..`97`) or `null`. */
export function matchIndonesianProvinceCode(rawLabel: string): string | null {
  const norm = normalizeProvinceLabel(rawLabel);
  if (!norm || AGGREGATE_LABEL_RE.test(norm)) {
    return null;
  }
  return ALIAS_TO_CODE.get(norm) ?? null;
}

export interface ProvinceMapDatum {
  code: string;
  label: string;
  value: number;
  rank: number;
}

function finalizeProvinceMap(
  entries: Array<{ code: string; label: string; value: number }>,
): Map<string, ProvinceMapDatum> {
  const ranked = [...entries].sort((a, b) => b.value - a.value);
  const rankMap = new Map<string, number>();
  ranked.forEach((item, idx) => rankMap.set(item.code, idx + 1));

  const out = new Map<string, ProvinceMapDatum>();
  for (const item of entries) {
    out.set(item.code, {
      ...item,
      rank: rankMap.get(item.code) ?? 0,
    });
  }
  return out;
}

/**
 * Extracts province-level numeric values from chart rows for Choropleth rendering.
 */
export function extractProvinceMapData(
  rows: Array<Record<string, string | number | null>>,
  xAxisKey: string,
  seriesKey: string,
): Map<string, ProvinceMapDatum> {
  const entries: Array<{ code: string; label: string; value: number }> = [];
  const seen = new Set<string>();

  for (const row of rows) {
    const rawLabel = cleanBpsText(String(row[xAxisKey] ?? "")).trim();
    const code = matchIndonesianProvinceCode(rawLabel);
    if (!code || seen.has(code)) continue;
    const rawVal = row[seriesKey];
    const num = parseBpsNumericValue(rawVal);
    if (num === null || !Number.isFinite(num)) continue;
    seen.add(code);
    entries.push({ code, label: rawLabel, value: num });
  }

  return finalizeProvinceMap(entries);
}

export interface TableProvincePeriodOption {
  colIndex: number;
  label: string;
}

export interface TableProvinceMapMeta {
  labelColIndex: number;
  periods: TableProvincePeriodOption[];
  defaultColIndex: number;
}

/**
 * Inspects a BPS table (including multi-period dynamic tables whose chart only plots 5 lines)
 * and returns selectable numeric period/column options when at least 4 provinces are present.
 */
export function extractProvinceMapOptionsFromTable(
  table: Pick<BpsTableResult, "headers" | "rows">,
): TableProvinceMapMeta | null {
  if (!table || table.headers.length < 2 || table.rows.length < 4) return null;

  let labelColIndex = -1;
  let bestMatches = 0;
  for (let colIdx = 0; colIdx < Math.min(table.headers.length, 3); colIdx += 1) {
    const seen = new Set<string>();
    for (const row of table.rows) {
      const code = matchIndonesianProvinceCode(String(row[colIdx] ?? ""));
      if (code) seen.add(code);
    }
    if (seen.size > bestMatches) {
      bestMatches = seen.size;
      labelColIndex = colIdx;
    }
  }
  if (labelColIndex < 0 || bestMatches < 4) return null;

  const periods: TableProvincePeriodOption[] = [];
  for (let colIdx = 0; colIdx < table.headers.length; colIdx += 1) {
    if (colIdx === labelColIndex) continue;
    const rawHeader = cleanBpsText(table.headers[colIdx] ?? "").trim();
    if (/^(?:no\.?|nomor|kode(?:\s+(?:wilayah|prov(?:insi)?|bps|dagri))?|id)$/i.test(rawHeader)) {
      continue;
    }
    const seen = new Set<string>();
    for (const row of table.rows) {
      const code = matchIndonesianProvinceCode(String(row[labelColIndex] ?? ""));
      if (!code || seen.has(code)) continue;
      const num = parseBpsNumericValue(row[colIdx]);
      if (num !== null && Number.isFinite(num)) {
        seen.add(code);
      }
    }
    if (seen.size >= 4) {
      const label = rawHeader || `Kolom ${colIdx + 1}`;
      periods.push({ colIndex: colIdx, label });
    }
  }

  if (periods.length === 0) return null;
  return {
    labelColIndex,
    periods,
    defaultColIndex: periods[periods.length - 1].colIndex,
  };
}

/** Extracts province-level numeric data for a specific column of a BPS table. */
export function extractProvinceMapDataFromTable(
  table: Pick<BpsTableResult, "rows">,
  labelColIndex: number,
  valueColIndex: number,
): Map<string, ProvinceMapDatum> {
  const entries: Array<{ code: string; label: string; value: number }> = [];
  const seen = new Set<string>();

  for (const row of table.rows) {
    const rawLabel = cleanBpsText(String(row[labelColIndex] ?? "")).trim();
    const code = matchIndonesianProvinceCode(rawLabel);
    if (!code || seen.has(code)) continue;
    const num = parseBpsNumericValue(row[valueColIndex]);
    if (num === null || !Number.isFinite(num)) continue;
    seen.add(code);
    entries.push({ code, label: rawLabel, value: num });
  }

  return finalizeProvinceMap(entries);
}

export const QUANTILE_FILLS_LIGHT = ["#dbeafe", "#93c5fd", "#38bdf8", "#00669e", "#002b6a"] as const;
export const QUANTILE_INK_LIGHT = ["#0f172a", "#0f172a", "#0f172a", "#ffffff", "#ffffff"] as const;
export const QUANTILE_FILLS_DARK = ["#1e3a5f", "#1d4e89", "#0284c7", "#38bdf8", "#bae6fd"] as const;
export const QUANTILE_INK_DARK = ["#e2e8f0", "#f8fafc", "#f8fafc", "#0f172a", "#0f172a"] as const;

export function getChoroplethPalette(isDark: boolean) {
  return {
    fills: isDark ? QUANTILE_FILLS_DARK : QUANTILE_FILLS_LIGHT,
    inks: isDark ? QUANTILE_INK_DARK : QUANTILE_INK_LIGHT,
    emptyFill: isDark ? "#2a2a2e" : "#e5eaf1",
    emptyInk: isDark ? "#9ca3af" : "#64748b",
    stroke: isDark ? "#1a1a1c" : "#ffffff",
    activeStroke: "#e27303",
  };
}

interface IndonesiaChoroplethMapProps {
  dataByCode: Map<string, ProvinceMapDatum>;
  seriesLabel: string;
  unit?: string;
  periodOptions?: Array<{ value: string; label: string }>;
  selectedPeriod?: string;
  onSelectPeriod?: (value: string) => void;
}

export function IndonesiaChoroplethMap({
  dataByCode,
  seriesLabel,
  unit,
  periodOptions,
  selectedPeriod,
  onSelectPeriod,
}: IndonesiaChoroplethMapProps) {
  const selectId = useId();
  const [hoveredCode, setHoveredCode] = useState<string | null>(null);
  const [selectedCode, setSelectedCode] = useState<string | null>(null);
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    const syncTheme = () => {
      setIsDark(
        document.documentElement.classList.contains("dark") ||
          document.documentElement.getAttribute("data-theme") === "dark",
      );
    };
    syncTheme();
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme"],
    });
    return () => observer.disconnect();
  }, []);

  const palette = getChoroplethPalette(isDark);

  const { minVal, maxVal } = useMemo(() => {
    const vals = Array.from(dataByCode.values()).map((d) => d.value);
    if (vals.length === 0) return { minVal: 0, maxVal: 0 };
    return { minVal: Math.min(...vals), maxVal: Math.max(...vals) };
  }, [dataByCode]);

  const focusedCode = hoveredCode ?? selectedCode;
  const activeTile = useMemo(() => {
    if (focusedCode) {
      return INDONESIA_PROVINCE_TILES.find((t) => t.code === focusedCode) ?? null;
    }
    let topCode: string | null = null;
    for (const [code, datum] of dataByCode.entries()) {
      if (datum.rank === 1) {
        topCode = code;
        break;
      }
    }
    return topCode ? INDONESIA_PROVINCE_TILES.find((t) => t.code === topCode) ?? null : null;
  }, [focusedCode, dataByCode]);

  const activeDatum = activeTile ? dataByCode.get(activeTile.code) : undefined;
  const activePathMeta = activeTile ? INDONESIA_PROVINCE_PATHS[activeTile.code] : undefined;

  const getBucket = (val: number): number => {
    if (maxVal <= minVal) return 2;
    const ratio = (val - minVal) / (maxVal - minVal);
    return Math.min(4, Math.max(0, Math.floor(ratio * 5)));
  };

  // Render hovered/selected province last so its highlight stroke sits cleanly above neighbors
  const orderedTiles = useMemo(() => {
    if (!focusedCode) return INDONESIA_PROVINCE_TILES;
    const rest: ProvinceTileDef[] = [];
    let focused: ProvinceTileDef | null = null;
    for (const tile of INDONESIA_PROVINCE_TILES) {
      if (tile.code === focusedCode) focused = tile;
      else rest.push(tile);
    }
    return focused ? [...rest, focused] : INDONESIA_PROVINCE_TILES;
  }, [focusedCode]);

  const { width: svgW, height: svgH } = INDONESIA_MAP_VIEWBOX;

  return (
    <div className="space-y-3">
      {/* Live hover / pinned readout + optional period selector */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-[10px] bg-[var(--bg-app)] px-3.5 py-2.5 text-xs">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="font-semibold text-[var(--text-primary)]">
              {activeTile?.name ?? "Peta Sebaran Provinsi"}
            </span>
            {activeDatum ? (
              <span className="font-bold tabular-nums text-[#003c80] dark:text-sky-300">
                {formatAxisTickValue(activeDatum.value)}
                {unit ? ` ${unit}` : ""}
              </span>
            ) : (
              <span className="text-[var(--text-secondary)]">Data tidak tersedia</span>
            )}
          </div>
          {activeDatum && (
            <p className="mt-0.5 tabular-nums text-[var(--text-secondary)]">
              Peringkat #{activeDatum.rank} dari {dataByCode.size} provinsi ({seriesLabel})
            </p>
          )}
        </div>

        {periodOptions && periodOptions.length > 1 && onSelectPeriod && (
          <div className="flex shrink-0 items-center gap-2">
            <label htmlFor={selectId} className="sr-only">
              Pilih periode atau seri peta
            </label>
            <select
              id={selectId}
              value={selectedPeriod ?? periodOptions[periodOptions.length - 1].value}
              onChange={(e) => onSelectPeriod(e.target.value)}
              className={`min-h-[44px] max-w-[200px] cursor-pointer rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] ${FOCUS}`}
            >
              {periodOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      <div className="overflow-x-auto">
        <svg
          viewBox={`0 0 ${svgW} ${svgH}`}
          data-map-min={String(minVal)}
          data-map-max={String(maxVal)}
          role="img"
          aria-label={`Peta choropleth 38 provinsi Indonesia untuk ${seriesLabel}`}
          className="mx-auto h-auto w-full min-w-[560px] max-w-[820px]"
        >
          {orderedTiles.map((tile) => {
            const pathMeta = INDONESIA_PROVINCE_PATHS[tile.code];
            if (!pathMeta) return null;
            const datum = dataByCode.get(tile.code);
            const isActive = focusedCode === tile.code;
            const isSelected = selectedCode === tile.code;
            const bucket = datum ? getBucket(datum.value) : -1;
            const fill = bucket >= 0 ? palette.fills[bucket] : palette.emptyFill;

            const toggleSelect = () => {
              setSelectedCode((prev) => (prev === tile.code ? null : tile.code));
            };

            return (
              <path
                key={tile.code}
                d={pathMeta.d}
                fill={fill}
                stroke={isActive ? palette.activeStroke : palette.stroke}
                strokeWidth={isActive ? 1.9 : 0.75}
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
                tabIndex={0}
                role="button"
                aria-pressed={isSelected}
                aria-label={
                  datum
                    ? `${tile.name}: ${formatAxisTickValue(datum.value)}${unit ? ` ${unit}` : ""}`
                    : `${tile.name}: tidak ada data`
                }
                onMouseEnter={() => setHoveredCode(tile.code)}
                onMouseLeave={() => setHoveredCode(null)}
                onFocus={() => setHoveredCode(tile.code)}
                onBlur={() => setHoveredCode(null)}
                onClick={toggleSelect}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    toggleSelect();
                  }
                }}
                style={{
                  cursor: "pointer",
                  outline: "none",
                  transition: "fill 160ms ease, stroke 120ms ease",
                }}
              />
            );
          })}

          {/* Subtle locator dot on the active province so small provinces like DKI/DIY stay obvious */}
          {focusedCode && activePathMeta && (
            <circle
              cx={activePathMeta.cx}
              cy={activePathMeta.cy}
              r={3.5}
              fill={palette.activeStroke}
              stroke="#ffffff"
              strokeWidth={1.4}
              pointerEvents="none"
            />
          )}
        </svg>
      </div>

      {/* Quantile Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-[var(--text-secondary)]">
        <span>Peta 38 Provinsi Indonesia ({dataByCode.size} terisi)</span>
        <div className="flex items-center gap-1.5">
          <span className="tabular-nums">{formatAxisTickValue(minVal)}</span>
          <div className="flex items-center gap-0.5" aria-hidden="true">
            {palette.fills.map((c) => (
              <span
                key={c}
                className="inline-block h-3 w-5 first:rounded-l-[3px] last:rounded-r-[3px]"
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
          <span className="tabular-nums">{formatAxisTickValue(maxVal)}</span>
        </div>
      </div>
    </div>
  );
}
