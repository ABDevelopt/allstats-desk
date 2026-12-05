# BPS Query Builder Architecture & Dynamic Table Optimization Guide

Reference guide for developing and optimizing multidimensional dynamic tables in Allstats Desk, distilled from live inspection of `https://www.bps.go.id/id/query-builder` and network capture (`api-anything`).

---

## 1. Verified Architecture of `bps.go.id/id/query-builder`

- **Frontend & Transport**: Next.js App Router using deployment-bound **Server Actions** (`POST /id/query-builder`, `Content-Type: text/plain;charset=UTF-8`, `Accept: text/x-component`, `next-action: <hash>`).
- **Initial Load Actions**:
  1. **Subject Categories (`subcat`)**: 3 top-level CSA categories (`514` Statistik Demografi dan Sosial, `515` Statistik Ekonomi, `516` Statistik Lingkungan Hidup dan Multi-domain).
  2. **CSA Subjects (`subject`)**: `sub_id: 519..569` mapped to `subcat_id`, `ntabel`, and `desc`.
  3. **Dynamic Variable Catalog**: Paginated (`per_page: 10`, ~1,767 national variables) with body `[{ locale: "id", keyword, page, subjectcsa }]`, returning `var_id`, `title`, `sub_id`, `sub_name`, `subcsa_id`, `subcsa_name`, `def`, `notes` (HTML), `vertical`, `unit`, `graph_id`, and `graph_name`.
- **Scope & Operational Constraints**:
  - The portal Query Builder only covers national data (`0000`) and caps selections at 2 datasets in a `Data Terpilih` cart.
  - Local `api-anything` op `bps-go-id` `listQueryBuilderVars` only fetches page 1 (10 unfiltered national items).
  - **Production Rule for Allstats Desk**: Always route dynamic catalog discovery and multidimensional queries through the internal Official Web API BPS (`/list/model/{subcat,subject,var,vervar,turvar,th,turtahun,data}/`) so all 549 domains (National, Province, Regency/City) are supported without depending on brittle `next-action` hashes.
- **Client-Side Export Pitfall Observed on Portal BPS**:
  - Portal BPS exports XLSX/CSV 100% client-side via SheetJS from `#query-result table`, and its CSV export leaks raw HTML tags (`<br /><ul><li>...`) inside `Keterangan Data`. Allstats Desk exports must always strip HTML and decode entities before writing CSV/JSON/Excel.

---

## 2. Data Fidelity & Metadata Standards for Allstats Desk

When parsing `/list/model/var/` and `/list/model/data/` in `src/lib/bps/webapi.ts` and `src/lib/bps/types.ts`:

1. **Preserve `labelvervar` (Official Row-Stub Heading)**:
   - Map `raw.labelvervar` (e.g., `"38 Provinsi"`, `"Komoditas"`, `"Kelompok Umur"`) into `BpsDynamicData` and `BpsDynamicTableMeta`.
   - Use `"Wilayah / Kategori"` only as a fallback when `labelvervar` is absent or empty.
2. **Preserve & Sanitize `notes` (`var[0].note` / `notes`)**:
   - Forward variable-level notes into `BpsTableResult.notes` so source survey remarks (e.g., Susenas, Sakernas, IHK) appear cleanly under `Keterangan Data :`.
   - Sanitize both raw HTML markup (`<p><br /></p>`, `<ul><li>`) and common BPS UTF-8/Latin-1 mojibake artifacts (`Â\u00a0` -> space, `â€’`/`â€“`/`â€”` -> `-`) in `src/lib/bps/text.ts`.
3. **Carry `graph_name` & `last_update` When Present**:
   - Use `graph_name` (`"bar"`, `"line"`) as a secondary chart-type hint alongside time-series detection in `TrendChart.tsx`.
4. **Optional Subject Filtering on Variable Discovery**:
   - When ontology resolution (`resolveBpsOntology`) identifies a high-confidence CSA subject, allow narrowing `/list/model/var/` queries instead of relying solely on noisy keyword matches.

---

## 3. UI/UX & Interactive Table Best Practices

All enhancements must follow the minimalist, backdoor-clean rules in `AGENTS.md` and centralized tokens in `src/lib/ui/styles.ts`:

1. **Multi-Level Hierarchical Table Headers (`<thead>`)**:
   - When a dynamic table has multiple characteristics (`turvar`) or multiple sub-periods (`turtahun`) across years, render grouped `<thead>` rows (`Karakteristik -> Tahun -> Turunan Tahun`) using `colspan` and `rowspan` instead of repeating long concatenated labels in every leaf column.
   - Maintain both vertical sticky headers (`sticky top-0`) and sticky row-stub column (`sticky left-0`) for horizontal scrolling.
2. **Localized Numeric Formatting (`id-ID`) Without Corrupting Raw Values**:
   - Format numeric table cells in Indonesian locale (`.` thousands separator, `,` decimal separator, `-` for null/missing) at render time while preserving raw numeric values for sorting, charting, and CSV/JSON/Excel export.
3. **Smart Dimension Defaults & Conditional Sub-Period Controls**:
   - Auto-select trivial single-value dimensions (e.g., `turtahun = Tahunan`).
   - Show a conditional `turtahun` filter only when `dynamicMeta.turtahun.length > 1` (e.g., monthly inflation or quarterly GRDP).
   - Never allow *silent no-op* actions: if a required dimension has zero selections, disable submission with clear helper feedback.
4. **Synchronized Table-to-Chart Slicing**:
   - Keep `TrendChart` aligned with active dynamic table slices (`turvar`, `turtahun`, `periodCount`, `rowFilter`) so visual trends match the exact numbers displayed in `DataTableView`.
5. **On-Demand Period Refinement & URL State (When Expanding Beyond Default 5 Years)**:
   - For deeper historical ranges or custom dimension combinations on an existing `varId`, prefer a lightweight internal API route (e.g., `/api/bps/dynamic`) over forcing a new LLM chat turn, and optionally sync active view parameters to URL state so users can refresh or share without losing their table configuration.
