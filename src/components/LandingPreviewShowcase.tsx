"use client";

import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import type { BpsChartSeries, BpsTableResult } from "@/lib/bps/types";
import { DataTableView } from "./DataTableView";
import { TrendChart } from "./TrendChart";

interface LandingPreviewShowcaseProps {
  onRunSampleQuery: (query: string) => void;
}

const SAMPLE_QUERY = "Persentase penduduk miskin Indonesia terbaru";

const PREVIEW_TABLES: BpsTableResult[] = [
  {
    id: "landing-preview-indicators",
    title: "Indikator Strategis BPS - Pusat (Contoh Hasil Web API)",
    domain: "0000",
    domainName: "Pusat",
    source: "webapi",
    subject: "Indikator Strategis",
    updatedAt: "November 2026",
    headers: ["Indikator", "Nilai", "Satuan", "Periode", "Keterangan"],
    rows: [
      [
        "Persentase Penduduk Miskin, Maret 2026",
        8.07,
        "Persen",
        "Semester 1 (Maret) 2026",
        "Survei Sosial Ekonomi Nasional (Susenas)",
      ],
      [
        "Pertumbuhan Ekonomi, Triwulan III 2026",
        5.47,
        "Persen",
        "Triwulan III 2026",
        "Ekonomi Indonesia Triwulan III-2026 Tumbuh 5,47 Persen (Y-on-Y)",
      ],
      [
        "Tingkat Pengangguran Terbuka, Februari 2026",
        4.68,
        "Persen",
        "Februari 2026",
        "Survei Angkatan Kerja Nasional (Sakernas)",
      ],
      [
        "Inflasi Year on Year, November 2026",
        3.01,
        "Persen",
        "November 2026",
        "Perkembangan Indeks Harga Konsumen (y-on-y)",
      ],
      [
        "Inflasi Month to Month, November 2026",
        -0.04,
        "Persen",
        "November 2026",
        "Perkembangan Indeks Harga Konsumen (m-to-m)",
      ],
      [
        "Gini Rasio, Maret 2026",
        0.368,
        "Indeks",
        "Semester 1 (Maret) 2026",
        "Tingkat ketimpangan pengeluaran penduduk Indonesia",
      ],
    ],
    notes:
      "Contoh pratinjau berdasarkan data Web API BPS (https://webapi.bps.go.id/v1/api/list/model/indicators/domain/0000/lang/ind/).",
    officialUrl:
      "https://www.bps.go.id/id/statistics-table/2/MTkyIzI=/persentase-penduduk-miskin-maret-2026.html",
    apiEndpoint:
      "https://webapi.bps.go.id/v1/api/list/model/indicators/domain/0000/lang/ind/",
  },
];

const PREVIEW_CHARTS: BpsChartSeries[] = [
  {
    id: "landing-preview-chart",
    title: "Perbandingan Indikator Makro Persentase (2026)",
    subtitle: "Contoh grafik interaktif yang disusun dari data Web API BPS",
    unit: "Persen",
    xAxisKey: "label",
    chartType: "bar",
    seriesKeys: [{ key: "nilai", label: "Capaian (%)" }],
    data: [
      { label: "Penduduk Miskin (Mar)", nilai: 8.07 },
      { label: "Ekonomi YoY (TW III)", nilai: 5.47 },
      { label: "TPT (Feb)", nilai: 4.68 },
      { label: "Inflasi YoY (Nov)", nilai: 3.01 },
      { label: "Inflasi MtM (Nov)", nilai: -0.04 },
    ],
  },
];

/**
 * Interactive landing-page showcase displaying an authentic Web API BPS chart
 * and filterable/exportable table before users launch a query.
 */
export function LandingPreviewShowcase({
  onRunSampleQuery,
}: LandingPreviewShowcaseProps) {
  const [hasMounted, setHasMounted] = useState(false);

  useEffect(() => {
    setHasMounted(true);
  }, []);

  return (
    <section
      aria-label="Contoh grafik dan tabel hasil pencarian"
      className="mt-10"
    >
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-[var(--text-primary)]">
            Contoh Grafik &amp; Tabel Hasil Pencarian
          </h2>
          <p className="mt-1 text-pretty text-sm text-[var(--text-secondary)]">
            Pratinjau interaktif grafik dan tabel siap ekspor (CSV/JSON) yang disusun langsung
            dari Web API BPS.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onRunSampleQuery(SAMPLE_QUERY)}
          className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-[10px] bg-[#003c80] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#002b6a] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003c80]"
        >
          <span>Jelajahi di Workspace</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      <div className="space-y-5">
        {hasMounted ? (
          <TrendChart charts={PREVIEW_CHARTS} tables={PREVIEW_TABLES} />
        ) : (
          <div
            aria-hidden="true"
            className="h-[430px] w-full rounded-[16px] bg-[var(--bg-surface)] p-5 shadow-[var(--surface-shadow)]"
          >
            <div className="allstats-skeleton h-full w-full rounded-[10px]" />
          </div>
        )}

        <DataTableView tables={PREVIEW_TABLES} />
      </div>
    </section>
  );
}
