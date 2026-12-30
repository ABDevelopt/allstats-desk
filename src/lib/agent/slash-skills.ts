import type { AgentPreferredTab } from "@/lib/bps/types";

/** Definition of a centralized slash-command skill for the BPS Data Agent. */
export interface SlashSkillDef {
  /** Primary canonical slash command (e.g. "/table"). */
  command: string;
  /** Alternative command aliases that resolve to the same skill. */
  aliases: string[];
  /** Concise UI label shown in the slash command menu and active chip. */
  label: string;
  /** Short user-facing summary of what the skill does. */
  description: string;
  /** Default workspace result tab to focus when this skill returns data. */
  preferredTab: AgentPreferredTab;
  /** Example prompt inserted or shown as a hint in the composer. */
  examplePrompt: string;
  /** Internal orchestration instruction appended to the agent prompt. */
  systemDirective: string;
}

/** Result of parsing a user message for a leading slash command. */
export interface ParsedSlashCommand {
  skill: SlashSkillDef | null;
  cleanQuery: string;
  rawCommand?: string;
}

/** Registry of all supported slash-command skills in display order. */
export const SLASH_SKILLS: SlashSkillDef[] = [
  {
    command: "/table",
    aliases: ["/tabel"],
    label: "Tabel Statistik",
    description: "Cari tabel statistik statis atau data tahunan BPS.",
    preferredTab: "tables",
    examplePrompt: "/table jumlah penduduk miskin Kalimantan Timur 2024",
    systemDirective:
      "Prioritize retrieving structured statistical tables using resolve_region, get_static_tables, get_static_table_detail, and get_yearbook_tables (falling back to search_bps_global or search_bps_deep if needed). Present normalized tables with exact units, periods, and specific bps.go.id citations.",
  },
  {
    command: "/dinamis",
    aliases: ["/dynamic"],
    label: "Tabel Dinamis",
    description: "Ambil data multidimensi yang bisa dipivot menurut wilayah dan periode.",
    preferredTab: "tables",
    examplePrompt: "/dinamis tingkat inflasi bulanan Indonesia 2024",
    systemDirective:
      "Prioritize multidimensional time-series queries using resolve_region, get_dynamic_variables, and get_dynamic_data so the response includes interactive dynamicMeta tables and trend charts. Include exact variable labels, units, and period coverage.",
  },
  {
    command: "/publikasi",
    aliases: ["/pub"],
    label: "Publikasi BPS",
    description: "Telusuri buku, laporan statistik, dan dokumen publikasi BPS.",
    preferredTab: "resources",
    examplePrompt: "/publikasi Penajam Paser Utara Dalam Angka 2025",
    systemDirective:
      "Prioritize finding official BPS publications using resolve_region and get_publications (supplemented by search_bps_global if needed), ordered by newest release year. Surface publication summaries, release dates, PDF links, and specific bps.go.id URLs.",
  },
  {
    command: "/pdf",
    aliases: ["/ekstrak"],
    label: "Ekstrak Tabel PDF",
    description: "Ambil tabel terindeks dari dokumen PDF publikasi atau rilis BPS.",
    preferredTab: "tables",
    examplePrompt: "/pdf penduduk miskin Kalimantan Timur Dalam Angka 2025",
    systemDirective:
      "Locate the target BPS publication or press release PDF via get_publications or get_press_releases, then read pre-indexed tables using read_publication_pdf (and get_yearbook_tables when applicable). Never imply instant full extraction of unindexed PDFs; when read_publication_pdf returns indexing: true, inform the user that background indexing is queued or they can open the PDF preview/table extractor on the publication card. Return clean structured tables and cite the exact document and page context.",
  },
  {
    command: "/infographic",
    aliases: ["/infografis"],
    label: "Infografis",
    description: "Temukan infografis visual BPS beserta ringkasan poin datanya.",
    preferredTab: "resources",
    examplePrompt: "/infographic pertumbuhan ekonomi Indonesia 2025",
    systemDirective:
      "Prioritize finding official BPS infographics using resolve_region, search_bps_global, and search_bps_deep targeting infographic content (and get_press_releases slides/thumbnails when relevant). Summarize the core figures and attach visual resource cards with specific bps.go.id links.",
  },
  {
    command: "/brs",
    aliases: ["/rilis"],
    label: "Berita Resmi Statistik",
    description: "Cari Berita Resmi Statistik terbaru beserta ringkasan dan tautan unduhan.",
    preferredTab: "resources",
    examplePrompt: "/brs tingkat pengangguran terbuka Februari 2025",
    systemDirective:
      "Prioritize official Berita Resmi Statistik (BRS) releases using resolve_region and get_press_releases, sorted newest first. Summarize headline figures accurately and attach PDF, slide, and specific bps.go.id links in resources.",
  },
  {
    command: "/indikator",
    aliases: ["/makro"],
    label: "Indikator Strategis",
    description: "Tampilkan ringkasan indikator makro strategis terkini dari BPS.",
    preferredTab: "resources",
    examplePrompt: "/indikator makro ekonomi Kalimantan Timur terbaru",
    systemDirective:
      "Prioritize retrieving strategic macro indicators via resolve_region and get_strategic_indicators (optionally pairing with get_dynamic_data when historical series add clarity). Highlight exact values, units, and reference periods.",
  },
  {
    command: "/banding",
    aliases: ["/compare", "/perbandingan"],
    label: "Bandingkan Data",
    description: "Bandingkan indikator antar wilayah atau beberapa periode dalam satu tabel & grafik.",
    preferredTab: "tables",
    examplePrompt: "/banding kemiskinan Kalimantan Timur dan Indonesia",
    systemDirective:
      "Prioritize cross-region or multi-period comparison. Resolve each mentioned region with resolve_region, retrieve matching dynamic data (get_dynamic_variables -> get_dynamic_data) or strategic indicators for each region/period, and synthesize a unified Markdown comparison table highlighting the latest period values side-by-side.",
  },
  {
    command: "/kbli",
    aliases: ["/kbli2025"],
    label: "Kode KBLI 2025",
    description: "Cari kode KBLI 2025 dari nama usaha atau cek detail kode tertentu.",
    preferredTab: "resources",
    examplePrompt: "/kbli warung makan",
    systemDirective:
      "Resolve KBLI 2025 business classification codes using resolve_bps_concept with scheme='kbli2025'. Return a concise Markdown table of matching 5-digit codes, names, and categories.",
  },
  {
    command: "/kbji",
    aliases: ["/kbji2026"],
    label: "Kode KBJI 2026",
    description: "Cari kode KBJI 2026 dari nama pekerjaan atau cek detail kode jabatan.",
    preferredTab: "resources",
    examplePrompt: "/kbji guru SD",
    systemDirective:
      "Resolve KBJI 2026 occupation classification codes using resolve_bps_concept with scheme='kbji2026'. Return a concise Markdown table of matching 6-digit codes, names, and major groups.",
  },
];

const SKILL_BY_TOKEN = new Map<string, SlashSkillDef>(
  SLASH_SKILLS.flatMap((skill) => [
    [skill.command.toLowerCase(), skill] as const,
    ...skill.aliases.map((alias) => [alias.toLowerCase(), skill] as const),
  ]),
);

/**
 * Parses a raw user input string for a leading slash command (canonical or alias).
 * Always preserves the full trimmed input in `cleanQuery` if the slash token is unknown.
 */
export function parseSlashCommand(rawInput: string): ParsedSlashCommand {
  const trimmed = rawInput.trim();
  if (!trimmed.startsWith("/")) {
    return { skill: null, cleanQuery: trimmed };
  }

  const match = trimmed.match(/^(\/[a-zA-Z0-9_-]+)(?:\s+([\s\S]*))?$/);
  if (!match) {
    return { skill: null, cleanQuery: trimmed };
  }

  const rawCommand = match[1];
  const rest = (match[2] ?? "").trim();
  const skill = SKILL_BY_TOKEN.get(rawCommand.toLowerCase()) ?? null;

  if (!skill) {
    return {
      skill: null,
      cleanQuery: trimmed,
      rawCommand,
    };
  }

  return {
    skill,
    cleanQuery: rest,
    rawCommand,
  };
}

/**
 * Filters registered slash skills by command or alias prefix for autocomplete UI.
 */
export function filterSlashSkills(prefix: string): SlashSkillDef[] {
  const trimmed = prefix.trim().toLowerCase();
  if (!trimmed || trimmed === "/") {
    return [...SLASH_SKILLS];
  }

  const normalized = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  return SLASH_SKILLS.filter(
    (skill) =>
      skill.command.toLowerCase().startsWith(normalized) ||
      skill.aliases.some((alias) => alias.toLowerCase().startsWith(normalized)),
  );
}
