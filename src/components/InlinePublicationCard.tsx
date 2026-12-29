"use client";

import { useEffect, useState } from "react";
import { BookOpen, Calendar, ExternalLink, FileDown, Table2 } from "lucide-react";
import { buildBpsCoverProxyUrl, formatIndonesianDate } from "@/lib/bps/publication-match";
import { formatRegionLabel } from "@/lib/bps/region-label";
import { cleanBpsText } from "@/lib/bps/text";
import type { BpsResourceItem } from "@/lib/bps/types";
import { sanitizeBpsHref } from "@/lib/security/client-url";
import { BTN_NEUTRAL, BTN_PRIMARY, FOCUS, PANEL } from "@/lib/ui/styles";
import {
  InfographicLightboxModal,
  PdfReaderModal,
  type PdfReaderMode,
} from "./ResourceCards";

interface InlinePublicationCardProps {
  publication: BpsResourceItem;
}

export function InlinePublicationCard({ publication }: InlinePublicationCardProps) {
  const [hasCoverError, setHasCoverError] = useState(false);
  const [pdfModalMode, setPdfModalMode] = useState<PdfReaderMode | null>(null);
  const [isCoverPreviewOpen, setIsCoverPreviewOpen] = useState(false);

  const displayTitle = cleanBpsText(publication.title) || publication.title;
  const safeCoverUrl = buildBpsCoverProxyUrl({
    coverUrl: publication.coverUrl,
    pubId: publication.id,
    domain: publication.domain,
    title: displayTitle,
    kind: publication.kind,
  });
  const safePdfUrl = sanitizeBpsHref(publication.pdfUrl) ?? null;
  const safeOfficialUrl = sanitizeBpsHref(publication.officialUrl) ?? null;
  const displayDate = formatIndonesianDate(publication.date);
  const regionLabel =
    publication.domain && publication.domain !== "all"
      ? formatRegionLabel(publication.domain, publication.domainName)
      : null;

  useEffect(() => {
    setHasCoverError(false);
  }, [safeCoverUrl]);

  const showCoverImage = Boolean(safeCoverUrl && !hasCoverError);

  return (
    <>
      <article
        aria-label={`Publikasi: ${displayTitle}`}
        className={`${PANEL} mb-4 bg-[var(--bg-app)] p-3.5 sm:p-4`}
      >
        <div className="flex flex-col gap-3.5 sm:flex-row sm:items-start sm:gap-4">
          {/* Sampul Publikasi */}
          {showCoverImage ? (
            <button
              type="button"
              onClick={() => setIsCoverPreviewOpen(true)}
              aria-label={`Perbesar sampul ${displayTitle}`}
              className={`group mx-auto block w-[132px] shrink-0 overflow-hidden rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 shadow-xs transition hover:border-neutral-300 dark:hover:border-neutral-600 sm:mx-0 sm:w-[104px] md:w-[116px] ${FOCUS}`}
            >
              <img
                src={safeCoverUrl!}
                alt={`Sampul ${displayTitle}`}
                loading="eager"
                decoding="async"
                referrerPolicy="no-referrer"
                onError={() => setHasCoverError(true)}
                onLoad={(event) => {
                  if (event.currentTarget.naturalWidth === 0) {
                    setHasCoverError(true);
                  }
                }}
                className="aspect-[3/4] w-full rounded-[6px] object-contain transition-transform duration-200 group-hover:scale-[1.02]"
              />
            </button>
          ) : (
            <div
              aria-hidden="true"
              className="mx-auto flex aspect-[3/4] w-[112px] shrink-0 flex-col items-center justify-center gap-1.5 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 text-center sm:mx-0 sm:w-[96px]"
            >
              <BookOpen className="h-6 w-6 text-[#003c80] opacity-75 dark:text-sky-300" />
              <span className="text-[11px] font-medium leading-tight text-[var(--text-secondary)]">
                Sampul Publikasi
              </span>
            </div>
          )}

          {/* Informasi & Aksi Publikasi */}
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              Publikasi{regionLabel ? ` · ${regionLabel}` : ""}
            </p>

            <h4 className="mt-1 text-sm font-semibold leading-snug text-[var(--text-primary)] sm:text-[15.5px]">
              {safeOfficialUrl ? (
                <a
                  href={safeOfficialUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`rounded-[4px] transition hover:text-[#003c80] dark:hover:text-sky-300 ${FOCUS}`}
                >
                  {displayTitle}
                </a>
              ) : (
                displayTitle
              )}
            </h4>

            {(displayDate || publication.katNo || publication.issn || publication.size) && (
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs tabular-nums text-[var(--text-secondary)]">
                {displayDate && (
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5 shrink-0 opacity-75" aria-hidden="true" />
                    <span>{displayDate}</span>
                  </span>
                )}
                {publication.katNo && <span>Kat. {publication.katNo}</span>}
                {publication.issn && <span>ISSN {publication.issn}</span>}
                {publication.size && <span>{publication.size}</span>}
              </div>
            )}

            {(safePdfUrl || safeOfficialUrl) && (
              <div className="mt-3.5 flex flex-wrap items-center gap-2">
                {safePdfUrl && (
                  <button
                    type="button"
                    onClick={() => setPdfModalMode("preview")}
                    className={BTN_PRIMARY}
                  >
                    <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                    Baca PDF
                  </button>
                )}
                {safePdfUrl && (
                  <button
                    type="button"
                    onClick={() => setPdfModalMode("tables")}
                    className={BTN_NEUTRAL}
                  >
                    <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Ekstrak Tabel
                  </button>
                )}
                {safePdfUrl && (
                  <a
                    href={safePdfUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={BTN_NEUTRAL}
                  >
                    <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                    Unduh PDF
                  </a>
                )}
                {safeOfficialUrl && (
                  <a
                    href={safeOfficialUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={safePdfUrl ? BTN_NEUTRAL : BTN_PRIMARY}
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    Halaman Publikasi
                  </a>
                )}
              </div>
            )}
          </div>
        </div>
      </article>

      {pdfModalMode && safePdfUrl && (
        <PdfReaderModal
          title={displayTitle}
          pdfUrl={safePdfUrl}
          pubId={publication.id}
          domain={publication.domain}
          officialUrl={safeOfficialUrl ?? undefined}
          initialMode={pdfModalMode}
          onClose={() => setPdfModalMode(null)}
        />
      )}

      {isCoverPreviewOpen && safeCoverUrl && (
        <InfographicLightboxModal
          title={displayTitle}
          imageUrl={safeCoverUrl}
          officialUrl={safeOfficialUrl ?? undefined}
          ariaPrefix="Sampul Publikasi"
          onClose={() => setIsCoverPreviewOpen(false)}
        />
      )}
    </>
  );
}
