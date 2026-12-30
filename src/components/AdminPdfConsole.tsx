"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, LogOut, Play, RefreshCw, RotateCcw, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { VisitLogMonitor } from "@/components/VisitLogMonitor";
import {
  BTN_NEUTRAL,
  BTN_PRIMARY,
  CHIP,
  CHIP_OFF,
  CHIP_ON,
  FOCUS,
  INPUT,
  PAGE_MAIN_PADDING,
  PAGE_WIDTH,
  PANEL,
} from "@/lib/ui/styles";

interface PdfStats {
  available: boolean;
  publications: number;
  scannedPublications: number;
  tables: number;
  lowConfidenceTables: number;
  catalogEntries: number;
  jobs: { queued: number; running: number; done: number; failed: number };
}

interface PublicationRow {
  pubKey: string;
  pubTitle: string;
  domain: string;
  domainName?: string;
  officialUrl?: string;
  totalPages: number;
  scannedPdf: boolean;
  indexedAt: string;
  tableCount: number;
  lowConfidenceCount: number;
  aiExtractedCount: number;
  catalogCount: number;
}

interface JobRow {
  pubKey: string;
  pubTitle: string;
  domain: string;
  status: "queued" | "running" | "done" | "failed";
  attempts: number;
  maxAttempts: number;
  lastError?: string;
}

interface SnapshotResponse {
  stats: PdfStats;
  publications: PublicationRow[];
  jobs: JobRow[];
  geminiConfigured: boolean;
  message?: string;
  error?: string;
}

interface UsageSummaryResponse {
  available: boolean;
  days: number;
  totals: {
    visits: number;
    uniqueVisitors: number;
    searches: number;
    errorSearches: number;
    avgDurationMs: number;
    p95DurationMs: number;
    likes: number;
    dislikes: number;
  };
  topKeywords: Array<{ keyword: string; count: number }>;
  topPaths: Array<{ path: string; count: number }>;
  recentVisits: Array<{
    id: number;
    path: string;
    deviceGroup: string;
    referrerHost: string | null;
    createdAt: number;
  }>;
  recentSearches: Array<{
    id: number;
    messageId: string | null;
    queryText: string;
    responseText: string | null;
    feedback: "like" | "dislike" | null;
    domainCode: string | null;
    mode: string | null;
    activeSkill: string | null;
    durationMs: number | null;
    tableCount: number;
    status: string;
    createdAt: number;
  }>;
  recentFeedback: Array<{
    id: number;
    rating: "like" | "dislike";
    queryText: string | null;
    mode: string | null;
    activeSkill: string | null;
    createdAt: number;
  }>;
}

function formatTimestamp(ms: number): string {
  try {
    return new Date(ms).toLocaleString("id-ID", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "-";
  }
}

export function AdminPdfConsole({
  initialAuthenticated,
}: {
  initialAuthenticated: boolean;
}) {
  const [authenticated, setAuthenticated] = useState(initialAuthenticated);
  const [accessKey, setAccessKey] = useState("");
  const [authBusy, setAuthBusy] = useState(false);

  const [activeTab, setActiveTab] = useState<"pdf" | "visits" | "usage">("pdf");
  const [visitsRefreshKey, setVisitsRefreshKey] = useState(0);
  const [snapshot, setSnapshot] = useState<SnapshotResponse | null>(null);
  const [usage, setUsage] = useState<UsageSummaryResponse | null>(null);
  const [usageDays, setUsageDays] = useState<7 | 30 | 90>(30);
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [useAiFallback, setUseAiFallback] = useState(true);
  const [forceAi, setForceAi] = useState(false);
  const [domain, setDomain] = useState("6400");
  const [keyword, setKeyword] = useState("Dalam Angka");
  const [limit, setLimit] = useState(5);

  const loadSnapshot = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/pdf", { cache: "no-store" });
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      if (!res.ok) {
        throw new Error("Gagal memuat status ekstraksi PDF.");
      }
      const data = (await res.json()) as SnapshotResponse;
      setSnapshot(data);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal memuat data admin.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadUsage = useCallback(async (days = usageDays) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/usage?days=${days}`, { cache: "no-store" });
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      if (!res.ok) {
        throw new Error("Gagal memuat statistik kunjungan dan feedback.");
      }
      setUsage((await res.json()) as UsageSummaryResponse);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal memuat statistik usage.");
    } finally {
      setLoading(false);
    }
  }, [usageDays]);

  const handleUnauthorized = useCallback(() => {
    setAuthenticated(false);
  }, []);

  useEffect(() => {
    if (!authenticated) return;
    if (activeTab === "pdf") {
      void loadSnapshot();
    } else if (activeTab === "usage") {
      void loadUsage(usageDays);
    }
  }, [authenticated, activeTab, usageDays, loadSnapshot, loadUsage]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessKey.trim() || authBusy) return;
    setAuthBusy(true);
    try {
      const res = await fetch("/api/admin/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: accessKey }),
      });
      const data = (await res.json()) as { authenticated?: boolean; error?: string };
      if (!res.ok || !data.authenticated) {
        toast.error(data.error || "Kunci akses ditolak.");
        return;
      }
      setAccessKey("");
      setAuthenticated(true);
    } catch {
      toast.error("Gagal menghubungi server.");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/admin/auth", { method: "DELETE" }).catch(() => undefined);
    setAuthenticated(false);
    setSnapshot(null);
  };

  const runAction = async (
    actionKey: string,
    payload: Record<string, unknown>,
  ) => {
    if (busyKey) return;
    setBusyKey(actionKey);
    try {
      const res = await fetch("/api/admin/pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      const data = (await res.json()) as SnapshotResponse & { ok?: boolean };
      if (!res.ok) {
        toast.error(data.error || "Operasi gagal.");
        return;
      }
      setSnapshot(data);
      if (data.message) {
        if (data.ok === false) toast.error(data.message);
        else toast.success(data.message);
      }
    } catch {
      toast.error("Gagal menjalankan aksi ekstraksi.");
    } finally {
      setBusyKey(null);
    }
  };

  if (!authenticated) {
    return (
      <main className={`mx-auto w-full ${PAGE_WIDTH.wide} ${PAGE_MAIN_PADDING}`}>
        <form
          onSubmit={handleLogin}
          className={`${PANEL} mx-auto max-w-sm space-y-4 p-6`}
        >
          <div className="space-y-1">
            <h1 className="text-lg font-semibold text-[var(--text-primary)]">
              Akses Admin Internal
            </h1>
            <p className="text-sm text-[var(--text-secondary)]">
              Masukkan kunci akses untuk mengelola antrian ekstraksi PDF.
            </p>
          </div>
          <label className="block space-y-1.5 text-xs font-medium text-[var(--text-secondary)]">
            <span>Kunci Akses Admin</span>
            <input
              type="password"
              value={accessKey}
              onChange={(e) => setAccessKey(e.target.value)}
              autoComplete="current-password"
              placeholder="Masukkan ADMIN_ACCESS_KEY"
              className={`${INPUT} w-full`}
            />
          </label>
          <button
            type="submit"
            disabled={authBusy || !accessKey.trim()}
            className={`${BTN_PRIMARY} w-full justify-center`}
          >
            {authBusy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
            <span>Masuk</span>
          </button>
        </form>
      </main>
    );
  }

  const stats = snapshot?.stats;

  return (
    <main className={`mx-auto w-full ${PAGE_WIDTH.wide} ${PAGE_MAIN_PADDING} space-y-6`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[var(--text-primary)]">
            {activeTab === "pdf"
              ? "Kontrol Ekstraksi Tabel PDF"
              : activeTab === "visits"
                ? "Monitoring Log Kunjungan"
                : "Pencarian & Feedback Pengguna"}
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            {activeTab === "pdf" ? (
              <>
                Fallback AI:{" "}
                <span className="font-medium text-[var(--text-primary)]">
                  {snapshot?.geminiConfigured ? "Tersedia" : "Belum dikonfigurasi"}
                </span>
              </>
            ) : (
              "Data disimpan lokal dengan ID harian teracak dan masking PII otomatis (tanpa IP mentah)."
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loading || busyKey !== null}
            onClick={() => {
              if (activeTab === "pdf") void loadSnapshot();
              else if (activeTab === "visits") setVisitsRefreshKey((k) => k + 1);
              else void loadUsage(usageDays);
            }}
            className={BTN_NEUTRAL}
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
            <span>Muat Ulang</span>
          </button>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className={BTN_NEUTRAL}
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>Keluar</span>
          </button>
        </div>
      </div>

      {/* Tab Navigasi Admin */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Menu panel admin" className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "pdf"}
            onClick={() => setActiveTab("pdf")}
            className={`${CHIP} ${activeTab === "pdf" ? CHIP_ON : CHIP_OFF}`}
          >
            Ekstraksi PDF
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "visits"}
            onClick={() => setActiveTab("visits")}
            className={`${CHIP} ${activeTab === "visits" ? CHIP_ON : CHIP_OFF}`}
          >
            Log Kunjungan
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "usage"}
            onClick={() => setActiveTab("usage")}
            className={`${CHIP} ${activeTab === "usage" ? CHIP_ON : CHIP_OFF}`}
          >
            Pencarian & Feedback
          </button>
        </div>

        {(activeTab === "visits" || activeTab === "usage") && (
          <div className="flex items-center gap-1.5" role="group" aria-label="Rentang waktu">
            {([7, 30, 90] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setUsageDays(d)}
                className={`${CHIP} ${usageDays === d ? CHIP_ON : CHIP_OFF}`}
              >
                {d} hari
              </button>
            ))}
          </div>
        )}
      </div>

      {activeTab === "visits" ? (
        <VisitLogMonitor
          days={usageDays}
          refreshKey={visitsRefreshKey}
          onLoadingChange={setLoading}
          onUnauthorized={handleUnauthorized}
        />
      ) : activeTab === "usage" ? (
        <div className="space-y-6">
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {[
              { label: "Kunjungan", value: usage?.totals.visits ?? 0 },
              { label: "Pengunjung Unik", value: usage?.totals.uniqueVisitors ?? 0 },
              { label: "Pencarian", value: usage?.totals.searches ?? 0 },
              { label: "Rata-rata (dtk)", value: ((usage?.totals.avgDurationMs ?? 0) / 1000).toFixed(1) },
              { label: "Like", value: usage?.totals.likes ?? 0 },
              { label: "Dislike", value: usage?.totals.dislikes ?? 0 },
            ].map((item) => (
              <div key={item.label} className={`${PANEL} p-4`}>
                <p className="text-xs text-[var(--text-secondary)]">{item.label}</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums text-[var(--text-primary)]">
                  {item.value}
                </p>
              </div>
            ))}
          </section>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <section className={`${PANEL} overflow-hidden`}>
              <div className="border-b border-[var(--border-subtle)] px-5 py-3.5">
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Kata Kunci Populer
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Kata Kunci</th>
                      <th className="px-4 py-2.5 text-right font-medium">Jumlah</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {(usage?.topKeywords ?? []).map((item) => (
                      <tr key={item.keyword}>
                        <td className="max-w-[320px] truncate px-4 py-2.5 text-[var(--text-primary)]">
                          {item.keyword}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-[var(--text-secondary)]">
                          {item.count}
                        </td>
                      </tr>
                    ))}
                    {usage && usage.topKeywords.length === 0 && (
                      <tr>
                        <td colSpan={2} className="px-4 py-6 text-center text-[var(--text-secondary)]">
                          Belum ada pencarian tercatat.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            <section className={`${PANEL} overflow-hidden`}>
              <div className="border-b border-[var(--border-subtle)] px-5 py-3.5">
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Feedback Pengguna Terbaru
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Rating</th>
                      <th className="px-3 py-2.5 font-medium">Pertanyaan</th>
                      <th className="px-4 py-2.5 text-right font-medium">Waktu</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {(usage?.recentFeedback ?? []).map((item) => (
                      <tr key={item.id}>
                        <td
                          className={`px-4 py-2.5 font-semibold ${
                            item.rating === "like"
                              ? "text-[#27630a] dark:text-lime-300"
                              : "text-[#9e4700] dark:text-orange-300"
                          }`}
                        >
                          {item.rating === "like" ? "Like" : "Dislike"}
                        </td>
                        <td className="max-w-[260px] truncate px-3 py-2.5 text-[var(--text-primary)]">
                          {item.queryText || "-"}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-[var(--text-secondary)]">
                          {formatTimestamp(item.createdAt)}
                        </td>
                      </tr>
                    ))}
                    {usage && usage.recentFeedback.length === 0 && (
                      <tr>
                        <td colSpan={3} className="px-4 py-6 text-center text-[var(--text-secondary)]">
                          Belum ada feedback tercatat.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          <section className={`${PANEL} overflow-hidden`}>
            <div className="border-b border-[var(--border-subtle)] px-5 py-3.5">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Prompt, Respon & Feedback Pengguna
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] text-left text-xs">
                <thead className="bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Prompt / Pertanyaan</th>
                    <th className="px-3 py-2.5 font-medium">Respon</th>
                    <th className="px-3 py-2.5 font-medium">Feedback</th>
                    <th className="px-3 py-2.5 font-medium">Info</th>
                    <th className="px-4 py-2.5 text-right font-medium">Waktu</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] align-top">
                  {(usage?.recentSearches ?? []).map((item) => (
                    <tr key={item.id}>
                      <td className="max-w-[240px] px-4 py-3 font-medium text-[var(--text-primary)]">
                        {item.queryText}
                      </td>
                      <td className="max-w-[360px] px-3 py-3 text-[var(--text-secondary)]">
                        {item.responseText ? (
                          <details className="group">
                            <summary className="cursor-pointer list-none line-clamp-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] [&::-webkit-details-marker]:hidden">
                              {item.responseText}
                            </summary>
                            <p className="mt-1.5 whitespace-pre-wrap text-[var(--text-primary)]">
                              {item.responseText}
                            </p>
                          </details>
                        ) : (
                          <span>-</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        {item.feedback === "like" ? (
                          <span className="font-semibold text-[#27630a] dark:text-lime-300">
                            Like
                          </span>
                        ) : item.feedback === "dislike" ? (
                          <span className="font-semibold text-[#9e4700] dark:text-orange-300">
                            Dislike
                          </span>
                        ) : (
                          <span className="text-[var(--text-secondary)]">-</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-[11px] tabular-nums text-[var(--text-secondary)]">
                        <div>{item.activeSkill || item.mode || "-"}</div>
                        <div>
                          {item.domainCode || "-"} ·{" "}
                          {item.durationMs !== null ? `${(item.durationMs / 1000).toFixed(1)} dtk` : "-"}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-[var(--text-secondary)]">
                        {formatTimestamp(item.createdAt)}
                      </td>
                    </tr>
                  ))}
                  {usage && usage.recentSearches.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-[var(--text-secondary)]">
                        Belum ada prompt atau respon tercatat.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

        </div>
      ) : (
        <div className="space-y-6">

      {/* Ringkasan KPI */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          { label: "Publikasi", value: stats?.publications ?? 0 },
          { label: "Tabel Tersimpan", value: stats?.tables ?? 0 },
          { label: "Perlu Dicek", value: stats?.lowConfidenceTables ?? 0 },
          { label: "PDF Scan", value: stats?.scannedPublications ?? 0 },
          { label: "Antrian Job", value: stats?.jobs.queued ?? 0 },
          { label: "Job Gagal", value: stats?.jobs.failed ?? 0 },
        ].map((item) => (
          <div key={item.label} className={`${PANEL} p-4`}>
            <p className="text-xs text-[var(--text-secondary)]">{item.label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-[var(--text-primary)]">
              {item.value}
            </p>
          </div>
        ))}
      </section>

      {/* Kontrol Antrian & Fallback AI */}
      <section className={`${PANEL} space-y-4 p-5`}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-4 text-sm text-[var(--text-primary)]">
            <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={useAiFallback}
                onChange={(e) => setUseAiFallback(e.target.checked)}
                className={`h-4 w-4 rounded accent-[#003c80] ${FOCUS}`}
              />
              <span>Fallback AI otomatis</span>
            </label>
            <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={forceAi}
                onChange={(e) => setForceAi(e.target.checked)}
                className={`h-4 w-4 rounded accent-[#003c80] ${FOCUS}`}
              />
              <span>Paksa ekstraksi AI</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() =>
                void runAction("process_next", {
                  action: "process_next",
                  useAiFallback,
                  forceAi,
                })
              }
              className={BTN_PRIMARY}
            >
              {busyKey === "process_next" ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Play className="h-4 w-4" aria-hidden="true" />
              )}
              <span>Proses 1 Job</span>
            </button>
            <button
              type="button"
              disabled={busyKey !== null || (stats?.jobs.failed ?? 0) === 0}
              onClick={() => void runAction("retry_failed", { action: "retry_failed" })}
              className={BTN_NEUTRAL}
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>Retry Gagal</span>
            </button>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runAction("discover", {
              action: "discover",
              domain,
              keyword,
              limit,
            });
          }}
          className="grid grid-cols-1 gap-3 border-t border-[var(--border-subtle)] pt-4 sm:grid-cols-[120px_1fr_96px_auto]"
        >
          <input
            value={domain}
            onChange={(e) => setDomain(e.target.value)}
            maxLength={4}
            placeholder="6400"
            aria-label="Kode wilayah BPS 4 digit"
            className={`${INPUT} font-mono tabular-nums`}
          />
          <input
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="Kata kunci publikasi (mis. Dalam Angka)"
            aria-label="Kata kunci publikasi"
            className={INPUT}
          />
          <input
            type="number"
            min={1}
            max={15}
            value={limit}
            onChange={(e) => setLimit(Math.max(1, Math.min(15, Number(e.target.value) || 5)))}
            aria-label="Jumlah maksimal publikasi"
            className={`${INPUT} tabular-nums`}
          />
          <button
            type="submit"
            disabled={busyKey !== null || !/^\d{4}$/.test(domain)}
            className={BTN_NEUTRAL}
          >
            {busyKey === "discover" ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : null}
            <span>Antrekan Publikasi</span>
          </button>
        </form>
      </section>

      {/* Tabel Publikasi Terindeks */}
      <section className={`${PANEL} overflow-hidden`}>
        <div className="border-b border-[var(--border-subtle)] px-5 py-3.5">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Publikasi Terindeks ({snapshot?.publications.length ?? 0})
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className="bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
              <tr>
                <th className="px-4 py-3 font-medium">Publikasi</th>
                <th className="px-3 py-3 font-medium">Wilayah</th>
                <th className="px-3 py-3 text-right font-medium">Tabel</th>
                <th className="px-3 py-3 text-right font-medium">Perlu Cek</th>
                <th className="px-3 py-3 text-right font-medium">Mode AI</th>
                <th className="px-4 py-3 text-right font-medium">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {(snapshot?.publications ?? []).map((pub) => (
                <tr key={pub.pubKey} className="hover:bg-[var(--bg-elevated)]/50">
                  <td className="max-w-[340px] px-4 py-3">
                    <div className="truncate font-medium text-[var(--text-primary)]" title={pub.pubTitle}>
                      {pub.pubTitle}
                    </div>
                    <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-secondary)]">
                      {pub.totalPages} hal. · {pub.catalogCount} katalog
                      {pub.scannedPdf ? " · Scan" : ""}
                    </div>
                  </td>
                  <td className="px-3 py-3 font-mono tabular-nums text-[var(--text-secondary)]">
                    {pub.domain}
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums text-[var(--text-primary)]">
                    {pub.tableCount}
                  </td>
                  <td
                    className={`px-3 py-3 text-right tabular-nums ${
                      pub.lowConfidenceCount > 0
                        ? "font-semibold text-[#9e4700] dark:text-orange-300"
                        : "text-[var(--text-secondary)]"
                    }`}
                  >
                    {pub.lowConfidenceCount}
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums text-[var(--text-secondary)]">
                    {pub.aiExtractedCount}
                  </td>
                  <td className="px-4 py-2 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busyKey !== null}
                        onClick={() =>
                          void runAction(`re:${pub.pubKey}`, {
                            action: "reextract",
                            pubKey: pub.pubKey,
                            useAiFallback: true,
                            forceAi: true,
                          })
                        }
                        className={BTN_NEUTRAL}
                      >
                        {busyKey === `re:${pub.pubKey}` ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>Ekstrak AI</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyKey !== null}
                        aria-label={`Hapus ${pub.pubTitle}`}
                        onClick={() =>
                          void runAction(`del:${pub.pubKey}`, {
                            action: "delete",
                            pubKey: pub.pubKey,
                          })
                        }
                        className={`${BTN_NEUTRAL} min-w-[44px] px-2.5`}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {snapshot && snapshot.publications.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[var(--text-secondary)]">
                    Belum ada publikasi terindeks di database lokal.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Tabel Antrian Job */}
      <section className={`${PANEL} overflow-hidden`}>
        <div className="border-b border-[var(--border-subtle)] px-5 py-3.5">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Antrian Ekstraksi ({snapshot?.jobs.length ?? 0})
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-xs">
            <thead className="bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
              <tr>
                <th className="px-4 py-3 font-medium">Publikasi</th>
                <th className="px-3 py-3 font-medium">Status</th>
                <th className="px-3 py-3 text-right font-medium">Coba</th>
                <th className="px-4 py-3 font-medium">Catatan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {(snapshot?.jobs ?? []).map((job) => (
                <tr key={job.pubKey}>
                  <td className="max-w-[300px] truncate px-4 py-3 text-[var(--text-primary)]">
                    {job.pubTitle}
                  </td>
                  <td className="px-3 py-3 font-mono text-[11px] uppercase text-[var(--text-secondary)]">
                    {job.status}
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums text-[var(--text-secondary)]">
                    {job.attempts}/{job.maxAttempts}
                  </td>
                  <td className="max-w-[260px] truncate px-4 py-3 text-[var(--text-secondary)]">
                    {job.lastError || "-"}
                  </td>
                </tr>
              ))}
              {snapshot && snapshot.jobs.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-center text-[var(--text-secondary)]">
                    Antrian kosong.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
        </div>
      )}
    </main>
  );
}
