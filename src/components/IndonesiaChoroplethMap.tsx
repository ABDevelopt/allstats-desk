"use client";

import { useMemo, useState } from "react";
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
  { code: "11", abbr: "ACH", name: "Aceh", aliases: ["aceh", "nad", "nanggroe aceh darussalam"], col: 0, row: 0 },
  { code: "12", abbr: "SMU", name: "Sumatera Utara", aliases: ["sumatera utara", "sumut"], col: 0, row: 1 },
  { code: "13", abbr: "SMB", name: "Sumatera Barat", aliases: ["sumatera barat", "sumbar"], col: 0, row: 2 },
  { code: "14", abbr: "RIU", name: "Riau", aliases: ["riau"], col: 1, row: 1 },
  { code: "21", abbr: "KRI", name: "Kepulauan Riau", aliases: ["kepulauan riau", "kep riau", "kepri"], col: 2, row: 1 },
  { code: "15", abbr: "JMB", name: "Jambi", aliases: ["jambi"], col: 1, row: 2 },
  { code: "17", abbr: "BKL", name: "Bengkulu", aliases: ["bengkulu"], col: 0, row: 3 },
  { code: "16", abbr: "SMS", name: "Sumatera Selatan", aliases: ["sumatera selatan", "sumsel"], col: 1, row: 3 },
  { code: "19", abbr: "BBL", name: "Kep. Bangka Belitung", aliases: ["kepulauan bangka belitung", "kep bangka belitung", "bangka belitung", "babel"], col: 2, row: 2 },
  { code: "18", abbr: "LPG", name: "Lampung", aliases: ["lampung"], col: 1, row: 4 },

  // Jawa (Cols 2-5, Row 5) -> let's use 6 rows (0..5) so Jawa sits cleanly south of Sumatra & Kalimantan
  { code: "36", abbr: "BTN", name: "Banten", aliases: ["banten"], col: 2, row: 4 },
  { code: "31", abbr: "DKI", name: "DKI Jakarta", aliases: ["dki jakarta", "jakarta"], col: 3, row: 4 },
  { code: "32", abbr: "JBR", name: "Jawa Barat", aliases: ["jawa barat", "jabar"], col: 3, row: 5 },
  { code: "33", abbr: "JTG", name: "Jawa Tengah", aliases: ["jawa tengah", "jateng"], col: 4, row: 5 },
  { code: "34", abbr: "DIY", name: "DI Yogyakarta", aliases: ["di yogyakarta", "yogyakarta", "diy", "daerah istimewa yogyakarta"], col: 4, row: 6 },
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

  // Sulawesi (Cols 7-8, Rows 1-3)
  { code: "71", abbr: "SLU", name: "Sulawesi Utara", aliases: ["sulawesi utara", "sulut"], col: 8, row: 1 },
  { code: "75", abbr: "GTO", name: "Gorontalo", aliases: ["gorontalo"], col: 7, row: 1 },
  { code: "72", abbr: "SLT", name: "Sulawesi Tengah", aliases: ["sulawesi tengah", "sulteng"], col: 7, row: 2 },
  { code: "76", abbr: "SLB", name: "Sulawesi Barat", aliases: ["sulawesi barat", "sulbar"], col: 7, row: 3 },
  { code: "73", abbr: "SLS", name: "Sulawesi Selatan", aliases: ["sulawesi selatan", "sulsel"], col: 7, row: 4 },
  { code: "74", abbr: "SLG", name: "Sulawesi Tenggara", aliases: ["sulawesi tenggara", "sultra"], col: 8, row: 3 },

  // Maluku & Papua (Cols 9-12, Rows 1-4)
  { code: "82", abbr: "MLU", name: "Maluku Utara", aliases: ["maluku utara", "malut"], col: 9, row: 1 },
  { code: "81", abbr: "MLK", name: "Maluku", aliases: ["maluku"], col: 9, row: 3 },
  { code: "92", abbr: "PBD", name: "Papua Barat Daya", aliases: ["papua barat daya"], col: 10, row: 2 },
  { code: "91", abbr: "PPB", name: "Papua Barat", aliases: ["papua barat"], col: 10, row: 3 },
  { code: "94", abbr: "PPA", name: "Papua", aliases: ["papua"], col: 11, row: 2 },
  { code: "96", abbr: "PPT", name: "Papua Tengah", aliases: ["papua tengah"], col: 11, row: 3 },
  { code: "97", abbr: "PPP", name: "Papua Pegunungan", aliases: ["papua pegunungan"], col: 12, row: 2 },
  { code: "95", abbr: "PPS", name: "Papua Selatan", aliases: ["papua selatan"], col: 12, row: 3 },
];

const SORTED_ALIAS_PAIRS = INDONESIA_PROVINCE_TILES.flatMap((tile) =>
  tile.aliases.map((alias) => ({ code: tile.code, alias })),
).sort((a, b) => b.alias.length - a.alias.length);

function normalizeProvinceLabel(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\b(?:provinsi|prov\.?|daerah khusus ibukota)\b/gi, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Resolves a row label to an official 2-digit BPS province code (`11`..`97`) or `null`. */
export function matchIndonesianProvinceCode(rawLabel: string): string | null {
  const norm = normalizeProvinceLabel(rawLabel);
  if (!norm || /^(indonesia|nasional|jumlah|total|rata rata)$/i.test(norm)) {
    return null;
  }
  for (const { code, alias } of SORTED_ALIAS_PAIRS) {
    if (norm === alias) return code;
  }
  for (const { code, alias } of SORTED_ALIAS_PAIRS) {
    const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`(?:^|\\s)${escaped}(?:\\s|$)`, "i").test(norm)) {
      return code;
    }
  }
  return null;
}

export interface ProvinceMapDatum {
  code: string;
  label: string;
  value: number;
  rank: number;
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
    const rawLabel = String(row[xAxisKey] ?? "").trim();
    const code = matchIndonesianProvinceCode(rawLabel);
    if (!code || seen.has(code)) continue;
    const rawVal = row[seriesKey];
    const num = typeof rawVal === "number" ? rawVal : Number(rawVal);
    if (!Number.isFinite(num)) continue;
    seen.add(code);
    entries.push({ code, label: rawLabel, value: num });
  }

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

interface IndonesiaChoroplethMapProps {
  dataByCode: Map<string, ProvinceMapDatum>;
  seriesLabel: string;
  unit?: string;
}

const QUANTILE_FILLS_LIGHT = ["#dbeafe", "#93c5fd", "#38bdf8", "#00669e", "#002b6a"];
const QUANTILE_INK_LIGHT = ["#0f172a", "#0f172a", "#0f172a", "#ffffff", "#ffffff"];

export function IndonesiaChoroplethMap({
  dataByCode,
  seriesLabel,
  unit,
}: IndonesiaChoroplethMapProps) {
  const [hoveredCode, setHoveredCode] = useState<string | null>(null);

  const { minVal, maxVal } = useMemo(() => {
    const vals = Array.from(dataByCode.values()).map((d) => d.value);
    if (vals.length === 0) return { minVal: 0, maxVal: 0 };
    return { minVal: Math.min(...vals), maxVal: Math.max(...vals) };
  }, [dataByCode]);

  const activeTile = useMemo(() => {
    if (hoveredCode) {
      return INDONESIA_PROVINCE_TILES.find((t) => t.code === hoveredCode) ?? null;
    }
    let topCode: string | null = null;
    for (const [code, datum] of dataByCode.entries()) {
      if (datum.rank === 1) {
        topCode = code;
        break;
      }
    }
    return topCode ? INDONESIA_PROVINCE_TILES.find((t) => t.code === topCode) ?? null : null;
  }, [hoveredCode, dataByCode]);

  const activeDatum = activeTile ? dataByCode.get(activeTile.code) : undefined;

  const tileSize = 44;
  const gap = 5;
  const pad = 12;
  const cols = 13;
  const rows = 7;
  const svgW = pad * 2 + cols * tileSize + (cols - 1) * gap;
  const svgH = pad * 2 + rows * tileSize + (rows - 1) * gap;

  const getBucket = (val: number): number => {
    if (maxVal <= minVal) return 2;
    const ratio = (val - minVal) / (maxVal - minVal);
    return Math.min(4, Math.max(0, Math.floor(ratio * 4.99)));
  };

  return (
    <div className="space-y-3">
      {/* Live hover / highest-rank readout */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] bg-[var(--bg-app)] px-3.5 py-2.5 text-xs">
        <div className="min-w-0">
          <span className="font-semibold text-[var(--text-primary)]">
            {activeTile?.name ?? "Peta Sebaran Provinsi"}
          </span>
          {activeDatum ? (
            <span className="ml-2 font-bold tabular-nums text-[#003c80] dark:text-sky-300">
              {formatAxisTickValue(activeDatum.value)}
              {unit ? ` ${unit}` : ""}
            </span>
          ) : (
            <span className="ml-2 text-[var(--text-secondary)]">Data tidak tersedia</span>
          )}
        </div>
        {activeDatum && (
          <span className="tabular-nums text-[var(--text-secondary)]">
            Peringkat #{activeDatum.rank} dari {dataByCode.size} provinsi ({seriesLabel})
          </span>
        )}
      </div>

      <div className="overflow-x-auto">
        <svg
          viewBox={`0 0 ${svgW} ${svgH}`}
          role="img"
          aria-label={`Peta choropleth 38 provinsi Indonesia untuk ${seriesLabel}`}
          className="mx-auto h-auto w-full min-w-[540px] max-w-[740px]"
        >
          {INDONESIA_PROVINCE_TILES.map((tile) => {
            const x = pad + tile.col * (tileSize + gap);
            const y = pad + tile.row * (tileSize + gap);
            const datum = dataByCode.get(tile.code);
            const isActive = hoveredCode === tile.code;
            const bucket = datum ? getBucket(datum.value) : -1;
            const fill = bucket >= 0 ? QUANTILE_FILLS_LIGHT[bucket] : "var(--bg-elevated)";
            const ink = bucket >= 0 ? QUANTILE_INK_LIGHT[bucket] : "var(--text-secondary)";

            return (
              <g
                key={tile.code}
                tabIndex={0}
                role="button"
                aria-label={
                  datum
                    ? `${tile.name}: ${formatAxisTickValue(datum.value)}${unit ? ` ${unit}` : ""}`
                    : `${tile.name}: tidak ada data`
                }
                onMouseEnter={() => setHoveredCode(tile.code)}
                onMouseLeave={() => setHoveredCode(null)}
                onFocus={() => setHoveredCode(tile.code)}
                onBlur={() => setHoveredCode(null)}
                style={{ cursor: "pointer", outline: "none" }}
              >
                <rect
                  x={x}
                  y={y}
                  width={tileSize}
                  height={tileSize}
                  rx={8}
                  fill={fill}
                  stroke={isActive ? "#e27303" : "rgba(15, 23, 42, 0.12)"}
                  strokeWidth={isActive ? 2.2 : 1}
                />
                <text
                  x={x + tileSize / 2}
                  y={y + (datum ? 18 : 26)}
                  textAnchor="middle"
                  fill={ink}
                  fontSize="10.5"
                  fontWeight="700"
                  fontFamily="var(--font-sans)"
                >
                  {tile.abbr}
                </text>
                {datum && (
                  <text
                    x={x + tileSize / 2}
                    y={y + 33}
                    textAnchor="middle"
                    fill={ink}
                    fontSize="9.5"
                    fontWeight="600"
                    fontFamily="var(--font-sans)"
                  >
                    {formatAxisTickValue(datum.value)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Quantile Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-[var(--text-secondary)]">
        <span>Kartogram 38 Provinsi BPS (Barat ke Timur)</span>
        <div className="flex items-center gap-1.5">
          <span className="tabular-nums">{formatAxisTickValue(minVal)}</span>
          <div className="flex items-center gap-0.5" aria-hidden="true">
            {QUANTILE_FILLS_LIGHT.map((c) => (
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
