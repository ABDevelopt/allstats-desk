/**
 * Pure isomorphic formatter that turns internal BPS domain identifiers (`"all"`, `"0000"`,
 * `"6400"`, `"3300"`, etc.) into clean human-readable Indonesian region labels ("wilayah")
 * without exposing internal `"Domain"` terminology or numeric domain codes in the UI.
 */

const BUILTIN_REGION_NAMES: Record<string, string> = {
  all: "Semua Wilayah",
  "0000": "Pusat / Nasional",
  "1100": "Aceh",
  "1200": "Sumatera Utara",
  "1300": "Sumatera Barat",
  "1400": "Riau",
  "1500": "Jambi",
  "1600": "Sumatera Selatan",
  "1700": "Bengkulu",
  "1800": "Lampung",
  "1900": "Kepulauan Bangka Belitung",
  "2100": "Kepulauan Riau",
  "3100": "DKI Jakarta",
  "3200": "Jawa Barat",
  "3300": "Jawa Tengah",
  "3400": "DI Yogyakarta",
  "3500": "Jawa Timur",
  "3600": "Banten",
  "5100": "Bali",
  "5200": "Nusa Tenggara Barat",
  "5300": "Nusa Tenggara Timur",
  "6100": "Kalimantan Barat",
  "6200": "Kalimantan Tengah",
  "6300": "Kalimantan Selatan",
  "6400": "Kalimantan Timur",
  "6500": "Kalimantan Utara",
  "7100": "Sulawesi Utara",
  "7200": "Sulawesi Tengah",
  "7300": "Sulawesi Selatan",
  "7400": "Sulawesi Tenggara",
  "7500": "Gorontalo",
  "7600": "Sulawesi Barat",
  "8100": "Maluku",
  "8200": "Maluku Utara",
  "9100": "Papua Barat",
  "9200": "Papua Barat Daya",
  "9400": "Papua",
  "9500": "Papua Selatan",
  "9600": "Papua Tengah",
  "9700": "Papua Pegunungan",
  "6401": "Kabupaten Paser",
  "6402": "Kabupaten Kutai Barat",
  "6403": "Kabupaten Kutai Kartanegara",
  "6404": "Kabupaten Kutai Timur",
  "6405": "Kabupaten Berau",
  "6409": "Kabupaten Penajam Paser Utara",
  "6411": "Kabupaten Mahakam Ulu",
  "6471": "Kota Balikpapan",
  "6472": "Kota Samarinda",
  "6474": "Kota Bontang",
  "1275": "Kota Medan",
  "3273": "Kota Bandung",
  "3374": "Kota Semarang",
  "3578": "Kota Surabaya",
  "7371": "Kota Makassar",
};

/**
 * Formats an internal BPS domain code and optional resolved name into a clean
 * user-facing Indonesian region label without numeric domain codes.
 */
export function formatRegionLabel(
  domain?: string | null,
  domainName?: string | null,
): string {
  const cleanCode = (domain ?? "").trim().toLowerCase();
  const rawName = (domainName ?? "")
    .replace(/\s*\((?:domain\s+)?(?:\d{4}|all)\)\s*$/i, "")
    .replace(/^domain\s+/i, "")
    .trim();

  if (rawName) {
    if (/^semua(?:\s+domain(?:\s+bps)?|\s+wilayah)?$/i.test(rawName)) {
      return "Semua Wilayah";
    }
    if (/^(?:indonesia|pusat|nasional|pusat\s*\/\s*nasional|bps\s+ri(?:\s*\(nasional\))?)$/i.test(rawName)) {
      return "Pusat / Nasional";
    }
    if (BUILTIN_REGION_NAMES[rawName.toLowerCase()]) {
      return BUILTIN_REGION_NAMES[rawName.toLowerCase()];
    }
    if (!/^\d{4}$/.test(rawName)) {
      return rawName;
    }
  }

  if (cleanCode && BUILTIN_REGION_NAMES[cleanCode]) {
    return BUILTIN_REGION_NAMES[cleanCode];
  }

  if (/^\d{4}$/.test(cleanCode)) {
    const provKey = `${cleanCode.slice(0, 2)}00`;
    const provName = BUILTIN_REGION_NAMES[provKey];
    if (provName) {
      return provName;
    }
  }

  return "Wilayah Indonesia";
}
