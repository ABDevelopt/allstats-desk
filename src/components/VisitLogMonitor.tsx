"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Loader2, Search, X } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { BTN_NEUTRAL, FOCUS, INPUT, PANEL } from "@/lib/ui/styles";

type DeviceFilter = "all" | "desktop" | "mobile" | "bot" | "other";

interface VisitLogsResponse {
  available: boolean;
  days: number;
  totals: {
    visits: number;
    uniqueVisitors: number;
    botVisits: number;
    directVisits: number;
    activeDays: number;
  };
  dailyVisits: Array<{
    date: string;
    visits: number;
    uniqueVisitors: number;
  }>;
  deviceBreakdown: Array<{
    deviceGroup: string;
    count: number;
  }>;
  topPaths: Array<{
    path: string;
    count: number;
    uniqueVisitors: number;
  }>;
  topReferrers: Array<{
    referrerHost: string;
    count: number;
  }>;
  rows: Array<{
    id: number;
    visitorId: string;
    path: string;
    deviceGroup: string;
    referrerHost: string | null;
    createdAt: number;
  }>;
  totalRows: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

const DEVICE_LABELS: Record<string, string> = {
  desktop: "Desktop",
  mobile: "Mobile",
  bot: "Bot / Crawler",
  other: "Lainnya",
};

function formatTimestamp(ms: number): string {
  try {
    return new Date(ms).toLocaleString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "-";
  }
}

function formatDayShort(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}`;
}

export function VisitLogMonitor({
  days,
  refreshKey,
  onLoadingChange,
  onUnauthorized,
}: {
  days: 7 | 30 | 90;
  refreshKey: number;
  onLoadingChange: (loading: boolean) => void;
  onUnauthorized: () => void;
}) {
  const [data, setData] = useState<VisitLogsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);

  const [device, setDevice] = useState<DeviceFilter>("all");
  const [pathFilter, setPathFilter] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [excludeBots, setExcludeBots] = useState(true);
  const [page, setPage] = useState(1);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearchQuery(searchInput.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    setPage(1);
  }, [days, device, pathFilter, excludeBots]);

  const buildQueryString = useCallback(
    (includePaging: boolean) => {
      const params = new URLSearchParams();
      params.set("days", String(days));
      if (device !== "all") params.set("device", device);
      if (pathFilter) params.set("path", pathFilter);
      if (searchQuery) params.set("search", searchQuery);
      if (excludeBots) params.set("excludeBots", "1");
      if (includePaging) {
        params.set("page", String(page));
        params.set("pageSize", "25");
      }
      return params.toString();
    },
    [days, device, pathFilter, searchQuery, excludeBots, page],
  );

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      setLoading(true);
      onLoadingChange(true);
      try {
        const res = await fetch(`/api/admin/visits?${buildQueryString(true)}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (res.status === 401) {
          onUnauthorized();
          return;
        }
        if (!res.ok) {
          throw new Error("Gagal memuat log kunjungan.");
        }
        setData((await res.json()) as VisitLogsResponse);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        toast.error(err instanceof Error ? err.message : "Gagal memuat log kunjungan.");
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          onLoadingChange(false);
        }
      }
    };
    void load();
    return () => controller.abort();
  }, [buildQueryString, refreshKey, onLoadingChange, onUnauthorized]);

  const handleExportCsv = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const res = await fetch(`/api/admin/visits?${buildQueryString(false)}&format=csv`, {
        cache: "no-store",
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      if (!res.ok) {
        throw new Error("Gagal mengekspor CSV log kunjungan.");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `log-kunjungan-${days}h.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success("CSV log kunjungan diunduh.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal mengekspor CSV.");
    } finally {
      setExporting(false);
    }
  };

  const totalDevices = (data?.deviceBreakdown ?? []).reduce((sum, d) => sum + d.count, 0);
  const directPct =
    data && data.totals.visits > 0
      ? Math.round((data.totals.directVisits / data.totals.visits) * 100)
      : 0;

  return (
    <div className="space-y-6">
      {/* KPI Ringkasan */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          {
            label: "Total Kunjungan",
            value: (data?.totals.visits ?? 0).toLocaleString("id-ID"),
            hint: `${data?.totals.activeDays ?? 0} hari aktif`,
          },
          {
            label: "Pengunjung Unik",
            value: (data?.totals.uniqueVisitors ?? 0).toLocaleString("id-ID"),
            hint: "ID harian teracak",
          },
          {
            label: "Akses Langsung",
            value: (data?.totals.directVisits ?? 0).toLocaleString("id-ID"),
            hint: `${directPct}% tanpa rujukan`,
          },
          {
            label: "Kunjungan Bot",
            value: (data?.totals.botVisits ?? 0).toLocaleString("id-ID"),
            hint: excludeBots ? "Disembunyikan dari grafik" : "Ikut dihitung",
          },
        ].map((item) => (
          <div key={item.label} className={`${PANEL} p-4`}>
            <p className="text-xs text-[var(--text-secondary)]">{item.label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-[var(--text-primary)]">
              {item.value}
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">{item.hint}</p>
          </div>
        ))}
      </section>

      {/* Grafik Tren Kunjungan Harian */}
      <section className={`${PANEL} p-5`}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Tren Kunjungan Harian ({days} hari terakhir, UTC)
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Kunjungan total dibanding pengunjung unik per hari.
            </p>
          </div>
          <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 text-xs text-[var(--text-primary)]">
            <input
              type="checkbox"
              checked={excludeBots}
              onChange={(e) => {
                const next = e.target.checked;
                setExcludeBots(next);
                if (next && device === "bot") setDevice("all");
              }}
              className={`h-4 w-4 rounded accent-[#003c80] ${FOCUS}`}
            />
            <span>Sembunyikan bot</span>
          </label>
        </div>

        <div className="h-[240px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={data?.dailyVisits ?? []}
              margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
            >
              <CartesianGrid
                stroke="var(--border-subtle)"
                strokeDasharray="3 3"
                vertical={false}
              />
              <XAxis
                dataKey="date"
                tickFormatter={formatDayShort}
                tick={{ fontSize: 11, fill: "var(--text-secondary)" }}
                axisLine={false}
                tickLine={false}
                minTickGap={18}
              />
              <YAxis
                allowDecimals={false}
                tick={{ fontSize: 11, fill: "var(--text-secondary)" }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                cursor={{ fill: "var(--bg-elevated)", opacity: 0.6 }}
                contentStyle={{
                  backgroundColor: "var(--bg-surface)",
                  border: "1px solid var(--border-subtle)",
                  borderRadius: "10px",
                  fontSize: "12px",
                  color: "var(--text-primary)",
                }}
                labelFormatter={(label) => `Tanggal ${String(label)} (UTC)`}
                formatter={(value, name) => [
                  Number(value ?? 0).toLocaleString("id-ID"),
                  name === "visits" ? "Kunjungan" : "Pengunjung Unik",
                ]}
              />
              <Bar
                dataKey="visits"
                name="visits"
                fill="var(--chart-1)"
                radius={[4, 4, 0, 0]}
                maxBarSize={28}
              />
              <Bar
                dataKey="uniqueVisitors"
                name="uniqueVisitors"
                fill="var(--chart-2)"
                radius={[4, 4, 0, 0]}
                maxBarSize={28}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Distribusi Perangkat, Halaman & Sumber */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className={`${PANEL} p-5`}>
          <h2 className="mb-3 text-sm font-semibold text-[var(--text-primary)]">Perangkat</h2>
          <div className="space-y-3">
            {(data?.deviceBreakdown ?? []).map((item) => {
              const pct = totalDevices > 0 ? Math.round((item.count / totalDevices) * 100) : 0;
              return (
                <div key={item.deviceGroup} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[var(--text-primary)]">
                      {DEVICE_LABELS[item.deviceGroup] ?? item.deviceGroup}
                    </span>
                    <span className="tabular-nums text-[var(--text-secondary)]">
                      {item.count.toLocaleString("id-ID")} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                    <div
                      className="h-full rounded-full bg-[var(--chart-1)]"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
            {data && data.deviceBreakdown.length === 0 && (
              <p className="py-4 text-center text-xs text-[var(--text-secondary)]">
                Belum ada data perangkat.
              </p>
            )}
          </div>
        </div>

        <div className={`${PANEL} overflow-hidden`}>
          <div className="border-b border-[var(--border-subtle)] px-5 py-3.5">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Halaman Terpopuler
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {(data?.topPaths ?? []).map((item) => (
                  <tr key={item.path} className="hover:bg-[var(--bg-elevated)]/60">
                    <td className="px-4 py-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setPathFilter((prev) => (prev === item.path ? "" : item.path))
                        }
                        className={`min-h-[44px] w-full truncate text-left font-mono text-[var(--text-primary)] hover:underline ${FOCUS}`}
                        title={`Filter log ke ${item.path}`}
                      >
                        {item.path}
                      </button>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums text-[var(--text-secondary)]">
                      {item.count.toLocaleString("id-ID")}
                    </td>
                  </tr>
                ))}
                {data && data.topPaths.length === 0 && (
                  <tr>
                    <td colSpan={2} className="px-4 py-6 text-center text-[var(--text-secondary)]">
                      Belum ada halaman tercatat.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className={`${PANEL} overflow-hidden`}>
          <div className="border-b border-[var(--border-subtle)] px-5 py-3.5">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Sumber Rujukan
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {(data?.topReferrers ?? []).map((item) => (
                  <tr key={item.referrerHost}>
                    <td className="max-w-[200px] truncate px-4 py-2.5 text-[var(--text-primary)]">
                      {item.referrerHost}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums text-[var(--text-secondary)]">
                      {item.count.toLocaleString("id-ID")}
                    </td>
                  </tr>
                ))}
                {data && data.topReferrers.length === 0 && (
                  <tr>
                    <td colSpan={2} className="px-4 py-6 text-center text-[var(--text-secondary)]">
                      Belum ada rujukan tercatat.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Tabel Log Kunjungan */}
      <section className={`${PANEL} overflow-hidden`}>
        <div className="space-y-3 border-b border-[var(--border-subtle)] px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Log Kunjungan ({(data?.totalRows ?? 0).toLocaleString("id-ID")})
              </h2>
            </div>
            <button
              type="button"
              disabled={exporting || (data?.totalRows ?? 0) === 0}
              onClick={() => void handleExportCsv()}
              className={BTN_NEUTRAL}
            >
              {exporting ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="h-4 w-4" aria-hidden="true" />
              )}
              <span>Unduh CSV</span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_180px]">
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Cari halaman, sumber rujukan, atau ID pengunjung..."
                aria-label="Cari log kunjungan"
                className={`${INPUT} pl-10`}
              />
            </div>

            <select
              value={device}
              onChange={(e) => setDevice(e.target.value as DeviceFilter)}
              aria-label="Filter perangkat"
              className={INPUT}
            >
              <option value="all">Semua perangkat</option>
              <option value="desktop">Desktop</option>
              <option value="mobile">Mobile</option>
              {!excludeBots && <option value="bot">Bot / Crawler</option>}
              <option value="other">Lainnya</option>
            </select>
          </div>

          {pathFilter && (
            <div className="flex items-center gap-2 text-xs">
              <span className="text-[var(--text-secondary)]">Filter halaman:</span>
              <button
                type="button"
                onClick={() => setPathFilter("")}
                className={`${BTN_NEUTRAL} py-1 font-mono`}
              >
                <span>{pathFilter}</span>
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead className="bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
              <tr>
                <th className="px-4 py-2.5 font-medium">Waktu</th>
                <th className="px-3 py-2.5 font-medium">ID Pengunjung</th>
                <th className="px-3 py-2.5 font-medium">Halaman</th>
                <th className="px-3 py-2.5 font-medium">Perangkat</th>
                <th className="px-4 py-2.5 font-medium">Sumber Rujukan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {(data?.rows ?? []).map((row) => (
                <tr key={row.id} className="hover:bg-[var(--bg-elevated)]/40">
                  <td className="whitespace-nowrap px-4 py-2.5 tabular-nums text-[var(--text-secondary)]">
                    {formatTimestamp(row.createdAt)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 font-mono tabular-nums text-[var(--text-secondary)]">
                    {row.visitorId}
                  </td>
                  <td className="max-w-[260px] truncate px-3 py-2.5 font-mono text-[var(--text-primary)]">
                    {row.path}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-[var(--text-secondary)]">
                    {DEVICE_LABELS[row.deviceGroup] ?? row.deviceGroup}
                  </td>
                  <td className="max-w-[220px] truncate px-4 py-2.5 text-[var(--text-secondary)]">
                    {row.referrerHost || "langsung"}
                  </td>
                </tr>
              ))}
              {!loading && data && data.rows.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-[var(--text-secondary)]">
                    Tidak ada log kunjungan yang cocok dengan filter.
                  </td>
                </tr>
              )}
              {loading && !data && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-[var(--text-secondary)]">
                    Memuat log kunjungan...
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] px-5 py-3">
          <span className="text-xs tabular-nums text-[var(--text-secondary)]">
            Halaman {data?.page ?? 1} dari {data?.totalPages ?? 1}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading || (data?.page ?? 1) <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className={BTN_NEUTRAL}
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              <span>Sebelumnya</span>
            </button>
            <button
              type="button"
              disabled={loading || (data?.page ?? 1) >= (data?.totalPages ?? 1)}
              onClick={() => setPage((p) => p + 1)}
              className={BTN_NEUTRAL}
            >
              <span>Berikutnya</span>
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
