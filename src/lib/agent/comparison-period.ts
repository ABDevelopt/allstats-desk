// Compare observation periods, never publication dates or last-update timestamps.
const months = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];
const monthIndex = new Map<string, number>();
months.forEach((name, index) => {
  monthIndex.set(name.toLowerCase(), index + 1);
  monthIndex.set(name.slice(0, 3).toLowerCase(), index + 1);
});
monthIndex.set("agu", 8);
monthIndex.set("agt", 8);
monthIndex.set("sept", 9);

export function inflationBasis(text: string): string {
  const compact = text.toLowerCase().replace(/[-.\s]/g, "");
  if (/yearonyear|yeartoyear|yony|ytoy|yoy/.test(compact)) return "y-on-y";
  if (/monthtomonth|monthonmonth|mtom|monm|mtm|mom/.test(compact)) return "m-to-m";
  if (/yeartodate|ytd|ytod|tahunkalender/.test(compact)) return "y-to-d";
  if (/\binflasi bulanan\b/i.test(text)) return "m-to-m";
  return "";
}

export function subperiod(text: string) {
  const tokens = text.toLowerCase().match(/[a-z]+/g) ?? [];
  const found = tokens.map(t => monthIndex.get(t)).filter((m): m is number => !!m);
  if (found.length > 1) return null;
  const iso = text.match(/\b(?:19|20)\d{2}[-/](0?[1-9]|1[012])\b/);
  const month = found[0] ?? (iso ? Number(iso[1]) : undefined);
  if (month) return { label: months[month - 1], end: month };
  const part = text.match(/\b(triwulan|kuartal|tw|q|semester|sem)\s*[-.]?\s*(iv|iii|ii|i|[1-4])\b/i);
  if (part) {
    const semester = /^sem/i.test(part[1]);
    const index = Number(part[2]) || ["","I","II","III","IV"].indexOf(part[2].toUpperCase());
    if (semester && index > 2) return null;
    return { label: (semester ? "Semester " : "Triwulan ") + index, end: index * (semester ? 6 : 3) };
  }
  return { label: "", end: 12 };
}

export function observationPeriod(header: string, title: string) {
  const years = header.match(/\b(?:19|20)\d{2}\b/g) ?? [];
  const titleYears = title.match(/\b(?:19|20)\d{2}\b/g) ?? [];
  if (years.length > 1) return null;
  const year = years[0] ?? (titleYears.length === 1 ? titleYears[0] : undefined);
  if (!year) return null;
  let part = subperiod(header);
  if (!part) return null;
  if (!part.label && titleYears.length === 1 && titleYears[0] === year) {
    part = subperiod(title);
    if (!part) return null;
  }
  // A generic numeric column such as "Kode" cannot inherit a year from the title.
  if (!years.length && !subperiod(header)?.label && !/^(?:nilai|value|total|jumlah|persen|%)$/i.test(header.trim())) return null;
  const basis = inflationBasis(header) || inflationBasis(title);
  if (basis && !part.label) return null;
  const label = [part.label,year].filter(Boolean).join(" ");
  return { label, basis, year: Number(year), order: Number(year) * 12 + part.end };
}

/**
 * Computes a sortable numeric key (`YYYYMM`, e.g. `202403` for `"Semester 1 (Maret) 2024"`)
 * for ordering dynamic table columns and time-series chart rows chronologically.
 */
export function chronologicalPeriodOrder(text: string): number | null {
  const years = text.match(/\b(?:19|20)\d{2}\b/g);
  if (!years || years.length !== 1) return null;
  const year = Number(years[0]);
  const tokens = text.toLowerCase().match(/[a-z]+/g) ?? [];
  const foundMonths = tokens.map((t) => monthIndex.get(t)).filter((m): m is number => Boolean(m));
  if (foundMonths.length > 0) {
    return year * 100 + foundMonths[foundMonths.length - 1]!;
  }
  const iso = text.match(/\b(?:19|20)\d{2}[-/](0?[1-9]|1[012])\b/);
  if (iso) {
    return year * 100 + Number(iso[1]);
  }
  const part = text.match(/\b(triwulan|kuartal|tw|q|semester|sem)\s*[-.]?\s*(iv|iii|ii|i|[1-4])\b/i);
  if (part) {
    const isSem = /^sem/i.test(part[1]);
    const idx = Number(part[2]) || ["", "I", "II", "III", "IV"].indexOf(part[2].toUpperCase());
    if (idx >= 1 && (!isSem || idx <= 2)) {
      return year * 100 + idx * (isSem ? 6 : 3);
    }
  }
  return year * 100 + 12;
}
