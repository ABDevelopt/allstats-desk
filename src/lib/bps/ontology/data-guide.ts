import {
  BPS_ONTOLOGY_CONCEPTS,
  getDimensionProfileForConcept,
  getDisseminationBySurveyQuery,
  getDisseminationForConcept,
  resolveBpsOntology,
} from "./index";
import { resolveLocalDomainFromQuery } from "../domain-resolver";
import { inflationBasis, subperiod } from "@/lib/agent/comparison-period";
import type {
  AgentClarificationCard,
  AgentClarificationOption,
  AgentOntologyLink,
  AgentResponsePayload,
  BpsDomain,
} from "../types";
import type { ConversationWorkingMemory } from "@/lib/security/history-token";

type Pending = NonNullable<ConversationWorkingMemory["pendingData"]>;

const byId = (id?: string) => BPS_ONTOLOGY_CONCEPTS.find((c) => c.id === id);
const months =
  "Januari Februari Maret April Mei Juni Juli Agustus September Oktober November Desember".split(
    " ",
  );

const sourceQuestion =
  /\b(sumber(?:nya)?|hasil survei|dari survei|survei apa|survei mana|survei apa saja|publikasi apa|publikasi mana|diterbitkan|dipublikasikan|tabel apa|tabel mana|indikator apa|cari(?:nya)? di mana|nyarinya|di mana (?:cari|mencari|bisa|saya)|dapat dari mana|ada di mana|tersedia di mana)\b/i;

const mergePreservedMemory = (
  memory: ConversationWorkingMemory | null | undefined,
  activeTopic: string,
  pendingData?: Pending,
): ConversationWorkingMemory | undefined => {
  const { pendingData: _oldPending, ...base } = memory ?? {};
  void _oldPending;
  const trimmedTopic = activeTopic.trim();
  let recentTopics = base.recentTopics;
  const prevTopic = base.activeTopic?.trim();
  if (
    pendingData &&
    trimmedTopic &&
    prevTopic &&
    prevTopic.toLowerCase() !== trimmedTopic.toLowerCase() &&
    !memory?.pendingData
  ) {
    const prevSnapshot = {
      topic: prevTopic.slice(0, 120),
      ...(base.activeDomainId ? { domainId: base.activeDomainId } : {}),
      ...(base.activeDomainName ? { domainName: base.activeDomainName } : {}),
      ...(base.activeYears?.length ? { years: base.activeYears.slice(0, 4) } : {}),
      ...(base.recentTableIds?.length ? { recentTableIds: base.recentTableIds.slice(0, 3) } : {}),
      updatedAt: Date.now(),
    };
    const deduped = [prevSnapshot, ...(base.recentTopics ?? [])].filter(
      (item, idx, arr) =>
        item.topic.toLowerCase() !== trimmedTopic.toLowerCase() &&
        arr.findIndex((o) => o.topic.toLowerCase() === item.topic.toLowerCase()) === idx,
    );
    recentTopics = deduped.slice(0, 3);
  }
  const next: ConversationWorkingMemory = {
    ...base,
    ...(trimmedTopic ? { activeTopic: trimmedTopic } : {}),
    ...(recentTopics?.length ? { recentTopics } : {}),
    ...(pendingData ? { pendingData } : {}),
  };
  return Object.keys(next).length > 0 ? next : undefined;
};

const reply = (
  answer: string,
  activeTopic: string,
  relatedConcepts?: AgentOntologyLink[],
  memory?: ConversationWorkingMemory | null,
): AgentResponsePayload => {
  const workingMemory = mergePreservedMemory(memory, activeTopic);
  return {
    answer,
    mode: "fallback",
    tables: [],
    charts: [],
    resources: [],
    sources: [],
    toolsCalled: [],
    ...(workingMemory ? { workingMemory } : {}),
    ...(relatedConcepts?.length ? { relatedConcepts } : {}),
  };
};

function toOntologyLink(conceptId: string | undefined): AgentOntologyLink[] | undefined {
  const c = byId(conceptId);
  if (!c) return undefined;
  return [
    {
      id: c.id,
      label: c.prefLabel,
      domain: c.domain,
      summary: c.plainDefinition,
    },
  ];
}

function extractConceptBasis(conceptId: string, text: string): string {
  if (conceptId === "bps:inflasi" || conceptId === "bps:inflasi_inti") {
    return inflationBasis(text) || (/\btahunan\b/i.test(text) ? "y-on-y" : "");
  }
  if (conceptId === "bps:lpe") {
    const compact = text.toLowerCase().replace(/[-.\s]/g, "");
    if (/yearonyear|yeartoyear|yony|ytoy|yoy/.test(compact)) return "y-on-y";
    if (/quartertoquarter|qtoq|qtq|qoq/.test(compact)) return "q-to-q";
    if (/cumulativetocumulative|ctoc|ctc/.test(compact)) return "c-to-c";
    return "";
  }
  if (conceptId === "bps:pdrb" || conceptId === "bps:pdb") {
    if (/\b(?:adhb|harga berlaku|nominal)\b/i.test(text)) return "ADHB";
    if (/\b(?:adhk|harga konstan|riil)\b/i.test(text)) return "ADHK";
    return "";
  }
  return "";
}

function findBareIndicatorConcept(bare: string) {
  const clean = bare.trim().toLowerCase();
  if (!clean || /^(?:yoy|mtm|ytd|qtq|ctc)$/i.test(clean)) return undefined;
  const candidate = BPS_ONTOLOGY_CONCEPTS.find((c) => {
    if (c.entityKind === "activity") return false;
    if ([c.prefLabel, ...c.acronyms].some((label) => label.toLowerCase() === clean)) {
      return true;
    }
    return c.altLabels.some(
      (alt) => alt.toLowerCase() === clean && alt.split(/\s+/).length <= 4,
    );
  });
  return candidate;
}

const NON_REGION_REPLY_RE =
  /\b(?:batal|cancel|tidak|nggak|gak|enggak|jangan|ganti|berhenti|stop|halo|hai|hello|hi|selamat|terima kasih|makasih|thanks|apa|berapa|bagaimana|mengapa|kenapa|siapa|kapan|di mana|cari|carikan|tampilkan|lihat|bandingkan|publikasi|survei|sensus|tabel|grafik|pdf|brs)\b/i;

function extractFreeformRegionReply(text: string): string | undefined {
  if (NON_REGION_REPLY_RE.test(text)) return undefined;
  const stripped = text
    .replace(/\b(?:19|20)\d{2}\b/g, " ")
    .replace(
      /\b(?:terbaru|terakhir|terkini|bulanan|triwulanan|kuartalan|semesteran|tahunan|triwulan|kuartal|semester|y-?on-?y|m-?to-?m|y-?to-?d|q-?to-?q|c-?to-?c|yoy|mtm|ytd|qtq|ctc|adhb|adhk|januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember|i{1,3}|iv|[1-4])\b/gi,
      " ",
    )
    .replace(/[^a-zA-Z\s.-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!stripped || stripped.length < 3 || stripped.length > 48) return undefined;
  const words = stripped.split(" ").filter(Boolean);
  if (words.length === 0 || words.length > 5) return undefined;
  return words
    .map((w) =>
      /^(?:di|dan|ke|dari)$/i.test(w)
        ? w.toLowerCase()
        : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase(),
    )
    .join(" ");
}

export function guideDataRequest(
  raw: string,
  memory?: ConversationWorkingMemory | null,
  resolvedDomainOverride?: BpsDomain | null,
): AgentResponsePayload | string | undefined {
  const q = raw.trim().replace(/\bdimana\b/gi, "di mana").replace(/[?!.]+$/, "").trim();
  if (
    !q ||
    q.startsWith("/") ||
    /\b(?:kbli|kbji|bandingkan|perbandingan|vs|versus|bedanya|apa itu|definisi|jelaskan|rumus|formula|persamaan|notasi|cara menghitung|perbedaan|contoh soal|turunan|penurunan|pembuktian)\b/i.test(q)
  ) {
    return;
  }

  const prior = memory?.pendingData;
  const match = resolveBpsOntology(q).matches[0]?.concept;
  const previous =
    byId(prior?.concept) ?? resolveBpsOntology(memory?.activeTopic ?? "").matches[0]?.concept;
  const survey =
    getDisseminationBySurveyQuery(q) ??
    (sourceQuestion.test(q) && !match
      ? getDisseminationBySurveyQuery(memory?.activeTopic ?? "")
      : undefined);
  const domain =
    resolvedDomainOverride && resolvedDomainOverride.domain_id !== "all"
      ? resolvedDomainOverride
      : resolveLocalDomainFromQuery(q).domain;
  const year = q.match(/\b(?:19|20)\d{2}\b/)?.[0];
  const hasExplicitArtifactDownload =
    /\b(?:unduh|download|pdf|dalam angka|brs|berita resmi statistik|infografis|katalog|buku|dokumen)\b/i.test(
      q,
    );

  // 1. Peta Survei -> Indikator -> Seri Publikasi/BRS -> Pola Tabel
  if (
    !hasExplicitArtifactDownload &&
    (sourceQuestion.test(q) ||
      (survey &&
        !year &&
        domain.domain_id === "all" &&
        !/\b(?:terbaru|cari publikasi)\b/i.test(q)))
  ) {
    const isReferential =
      /\b(?:ini|itu|tadi|data tersebut|survei tersebut|nya)\b|nya\b|^(?:publikasi|survei|tabel|indikator) (?:apa|mana)$/i.test(
        q,
      );
    const concept = match ?? (isReferential ? previous : undefined);
    const guide = survey ?? getDisseminationForConcept(concept?.id);

    if (guide) {
      const indicators = guide.topics
        .map((id) => byId(id.startsWith("bps:") ? id : `bps:${id}`))
        .filter((c): c is NonNullable<typeof c> => Boolean(c && c.id !== "bps:inflasi_inti"));
      const labels = indicators.map((c) => c.prefLabel);
      const focus =
        survey || concept?.entityKind === "activity"
          ? labels.slice(0, 6).join(", ")
          : (concept?.prefLabel ?? labels[0] ?? guide.survey);

      const pubSection = guide.url
        ? [
            `Contoh publikasi rujukan ialah **${guide.title}**.`,
            guide.publicationSeries.length > 1
              ? `Seri publikasi dan BRS terkait:\n${guide.publicationSeries.map((p) => `- ${p}`).join("\n")}`
              : "",
          ]
            .filter(Boolean)
            .join("\n\n")
        : `Seri publikasi dan BRS terkait:\n${guide.publicationSeries.map((p) => `- ${p}`).join("\n")}`;

      const out = reply(
        [
          `**${guide.survey}**`,
          `Indikator yang bisa ditelusuri mencakup ${focus}.`,
          pubSection,
          `Kata kunci pencarian tabel:\n${guide.tables.map((t) => `- ${t}`).join("\n")}`,
        ].join("\n\n"),
        survey || concept?.entityKind === "activity" ? guide.survey : focus,
        toOntologyLink(concept?.id ?? guide.activityId ?? indicators[0]?.id),
        memory,
      );

      if (guide.url) {
        out.sources = [
          {
            title: guide.title,
            url: guide.url,
            sourceType: "scraper",
            resourceType: "publication",
          },
        ];
      }
      out.choices = labels.slice(0, 3);
      return out;
    }

    if (concept?.sourceSurvey) {
      return reply(
        `**${concept.prefLabel}**\n\nSumber penyusunan data ini adalah ${concept.sourceSurvey}.\n\nCoba cari tabel dengan kata kunci **${concept.catalogKeywords[0] || concept.prefLabel}**. Judul publikasi spesifik belum terpetakan.`,
        concept.prefLabel,
        toOntologyLink(concept.id),
        memory,
      );
    }

    if (year || domain.domain_id !== "all") {
      return;
    }

    return reply(
      "Data atau survei apa yang Anda maksud? Misalnya: inflasi, kemiskinan, PDRB, TPT, Sakernas, atau Susenas.",
      "",
      undefined,
      memory,
    );
  }

  // 2. Klarifikasi Opsi A untuk permintaan indikator yang masih umum (tanpa wilayah/periode/tahun)
  const bare = q.replace(
    /^(?:saya |aku )?(?:(?:mau|butuh|perlu|minta|cari|carikan|berapa|tampilkan|tolong|data|angka|nilai|tentang)\s+)+/i,
    "",
  );
  const start = findBareIndicatorConcept(bare);
  const concept = start ?? byId(prior?.concept);
  if (!concept) return;

  const dim = getDimensionProfileForConcept(concept.id);
  const part = subperiod(q)?.label;
  const latest = /\b(?:terbaru|terakhir|terkini)\b/i.test(q);
  const monthly = /\bbulanan\b/i.test(q);
  const quarterly = /\b(?:triwulan(?:an)?|kuartal(?:an)?)\b/i.test(q);
  const semiannual = /\bsemester(?:an)?\b/i.test(q);
  const annual = /\btahunan\b/i.test(q);
  const basis = extractConceptBasis(concept.id, q);

  const freeformRegion =
    !start &&
    prior &&
    !prior.region &&
    domain.domain_id === "all" &&
    !match
      ? extractFreeformRegionReply(q)
      : undefined;

  const hasClarificationSignal = Boolean(
    year ||
      part ||
      latest ||
      basis ||
      monthly ||
      quarterly ||
      semiannual ||
      annual ||
      domain.domain_id !== "all" ||
      freeformRegion,
  );

  if (
    !start &&
    (!prior ||
      (match && match.id !== concept.id && !basis) ||
      !hasClarificationSignal)
  ) {
    return;
  }

  const state: Pending = start ? { concept: concept.id } : { ...prior! };
  if (domain.domain_id !== "all") state.region = domain.domain_name;
  else if (freeformRegion) state.region = freeformRegion;
  if (year) state.year = year;
  if (latest && !year) {
    state.latest = true;
    delete state.year;
    delete state.period;
  }
  if (year || part) state.latest = false;

  if (monthly) state.frequency = "bulan";
  else if (quarterly) {
    state.frequency = "triwulan";
    if (!part) delete state.period;
  } else if (semiannual) {
    state.frequency = "semester";
    if (!part) delete state.period;
  } else if (annual) {
    if (concept.id === "bps:inflasi") {
      state.frequency ??= "bulan";
    } else {
      state.frequency = "tahun";
      delete state.period;
    }
  } else if (basis && (concept.id === "bps:inflasi" || concept.id === "bps:inflasi_inti")) {
    state.frequency ??= "bulan";
  }

  if (part) {
    state.period = part;
    if (part.startsWith("Triwulan")) {
      state.frequency = "triwulan";
    } else if (dim.semiannualPeriods?.includes(part)) {
      state.frequency = "semester";
    } else {
      state.frequency = "bulan";
    }
  }

  if (basis) state.basis = basis;

  const summary = [
    concept.prefLabel,
    state.region,
    state.basis,
    state.period,
    state.year,
    state.latest ? "terbaru" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const hasFreqStep = dim.frequencies.length > 1;
  const hasSubperiodStep =
    !state.latest &&
    state.frequency !== "tahun" &&
    (dim.frequencies.includes("monthly") ||
      dim.frequencies.includes("quarterly") ||
      dim.frequencies.includes("semiannual"));
  const hasBasisStep = Boolean(dim.basisChoices?.length);
  const totalSteps =
    1 + (hasFreqStep ? 1 : 0) + 1 + (hasSubperiodStep ? 1 : 0) + (hasBasisStep ? 1 : 0);

  const selectedSummary: Array<{ label: string; value: string }> = [];
  if (state.region) selectedSummary.push({ label: "Wilayah", value: state.region });
  if (state.frequency) {
    const freqLabel =
      state.frequency === "bulan"
        ? "Bulanan"
        : state.frequency === "triwulan"
          ? "Triwulanan"
          : state.frequency === "semester"
            ? "Semesteran"
            : "Tahunan";
    selectedSummary.push({ label: "Periode", value: freqLabel });
  }
  if (state.year) selectedSummary.push({ label: "Tahun", value: state.year });
  if (state.period) selectedSummary.push({ label: "Waktu", value: state.period });
  if (state.basis) selectedSummary.push({ label: "Dasar", value: state.basis });

  const ask = (
    step: number,
    question: string,
    options: AgentClarificationOption[],
    extra?: {
      hint?: string;
      allowOther?: boolean;
      otherPlaceholder?: string;
      gridColumns?: 1 | 2 | 3;
    },
  ): AgentResponsePayload => {
    const clarification: AgentClarificationCard = {
      topic: concept.prefLabel,
      step: Math.min(step, totalSteps),
      totalSteps,
      selectedSummary,
      question,
      ...(extra?.hint ? { hint: extra.hint } : {}),
      options,
      ...(extra?.allowOther ? { allowOther: true } : {}),
      ...(extra?.otherPlaceholder ? { otherPlaceholder: extra.otherPlaceholder } : {}),
      ...(extra?.gridColumns ? { gridColumns: extra.gridColumns } : {}),
    };
    const workingMemory = mergePreservedMemory(memory, concept.prefLabel, state);
    return {
      ...reply(`**${summary}**\n\n${question}`, concept.prefLabel, toOntologyLink(concept.id), memory),
      ...(workingMemory ? { workingMemory } : {}),
      choices: options.map((o) => o.value),
      clarification,
    };
  };

  // Langkah 1: Wilayah
  if (!state.region) {
    return ask(
      1,
      "Wilayah mana yang Anda butuhkan?",
      [
        {
          label: "Indonesia",
          value: "Indonesia",
          description: "Lanjut memilih periode dan tahun untuk tingkat nasional",
          recommended: true,
        },
        {
          label: "Indonesia terbaru",
          value: "Indonesia terbaru",
          description: "Langsung tampilkan data nasional periode paling mutakhir",
        },
      ],
      {
        hint: `Cakupan tersedia: ${dim.regionScope}.`,
        allowOther: true,
        otherPlaceholder: "Ketik nama provinsi, kabupaten, atau kota (mis. Kaltim, Surabaya)...",
      },
    );
  }

  // Langkah 2: Periodisitas (bila konsep punya >1 pilihan frekuensi)
  if (hasFreqStep && !state.frequency && !state.latest) {
    if (concept.id === "bps:inflasi") {
      return ask(2, "Pilih periode inflasi yang ingin dilihat", [
        {
          label: "Bulanan",
          value: "Bulanan",
          description: "Pilih satu bulan spesifik untuk dibandingkan",
          recommended: true,
        },
        {
          label: "Tahunan (y-on-y)",
          value: "Tahunan (y-on-y)",
          description: "Membandingkan bulan yang sama dengan tahun lalu",
        },
        {
          label: "Triwulanan",
          value: "Triwulanan",
          description: "Menampilkan rangkaian tiga bulan dalam satu triwulan",
        },
        {
          label: "Terbaru",
          value: "Terbaru",
          description: "Langsung tampilkan rilis inflasi paling mutakhir",
        },
      ]);
    }
    if (concept.id === "bps:ihk") {
      return ask(2, "Pilih periode Indeks Harga Konsumen (IHK)", [
        {
          label: "Bulanan",
          value: "Bulanan",
          description: "Data IHK untuk satu bulan tertentu",
          recommended: true,
        },
        {
          label: "Triwulanan",
          value: "Triwulanan",
          description: "Rangkaian tiga bulan dalam satu triwulan",
        },
        {
          label: "Terbaru",
          value: "Terbaru",
          description: "Langsung tampilkan IHK periode paling mutakhir",
        },
      ]);
    }
    if (dim.frequencies.includes("quarterly")) {
      return ask(2, "Pilih periode data yang dibutuhkan", [
        {
          label: "Triwulanan",
          value: "Triwulanan",
          description: "Rilis per triwulan (Triwulan I sampai IV)",
          recommended: true,
        },
        {
          label: "Tahunan",
          value: "Tahunan",
          description: "Ringkasan satu tahun penuh",
        },
        {
          label: "Terbaru",
          value: "Terbaru",
          description: "Langsung tampilkan data periode paling mutakhir",
        },
      ]);
    }
    if (dim.frequencies.includes("semiannual")) {
      const subLabel = dim.semiannualPeriods?.join(" dan ") ?? "Semesteran";
      return ask(2, "Pilih periode rilis data", [
        {
          label: "Semesteran",
          value: "Semesteran",
          description: `Pilih periode rilis ${subLabel}`,
          recommended: true,
        },
        {
          label: "Tahunan",
          value: "Tahunan",
          description: "Lihat seri angka tahunan",
        },
        {
          label: "Terbaru",
          value: "Terbaru",
          description: "Langsung tampilkan rilis paling mutakhir",
        },
      ]);
    }
    return ask(2, "Pilih periode data yang dibutuhkan", [
      {
        label: "Bulanan",
        value: "Bulanan",
        description: "Pilih satu bulan spesifik",
        recommended: true,
      },
      {
        label: "Tahunan",
        value: "Tahunan",
        description: "Ringkasan satu tahun penuh",
      },
      {
        label: "Terbaru",
        value: "Terbaru",
        description: "Langsung tampilkan periode paling mutakhir",
      },
    ]);
  }

  // Langkah 3: Tahun
  if (!state.year && !state.latest) {
    const now = new Date().getFullYear();
    const yearStep = hasFreqStep ? 3 : 2;
    const isAnnualOnly =
      state.frequency === "tahun" ||
      (dim.frequencies.length === 1 && dim.frequencies[0] === "annual");
    const yearChoices = isAnnualOnly
      ? [now - 1, now - 2, now - 3]
      : [now, now - 1, now - 2];
    return ask(
      yearStep,
      "Tahun berapa yang ingin dilihat?",
      [
        {
          label: "Terbaru",
          value: "Terbaru",
          description: "Ambil tahun terakhir yang sudah dirilis BPS",
          recommended: true,
        },
        ...yearChoices.map((y) => ({ label: String(y), value: String(y) })),
      ],
      {
        ...(isAnnualOnly
          ? {
              hint: "Data tahunan BPS umumnya dirilis pada akhir tahun atau tahun berikutnya.",
            }
          : {}),
        allowOther: true,
        otherPlaceholder: `Ketik tahun lain (mis. ${isAnnualOnly ? now : 2020})...`,
        gridColumns: 2,
      },
    );
  }

  // Langkah 4: Subperiode (Bulan / Triwulan / Semester)
  if (!state.period && !state.latest && state.frequency !== "tahun") {
    const subStep = hasFreqStep ? 4 : 3;
    if (state.frequency === "triwulan") {
      const hint = dim.quarterlyUsesMonthlyData
        ? "Akan menampilkan data bulanan dalam triwulan yang dipilih."
        : undefined;
      return ask(
        subStep,
        "Triwulan berapa?",
        [
          { label: "Triwulan I", value: "Triwulan I", description: "Januari sampai Maret" },
          { label: "Triwulan II", value: "Triwulan II", description: "April sampai Juni" },
          { label: "Triwulan III", value: "Triwulan III", description: "Juli sampai September" },
          { label: "Triwulan IV", value: "Triwulan IV", description: "Oktober sampai Desember" },
        ],
        { hint, gridColumns: 2 },
      );
    }
    if (state.frequency === "semester" && dim.semiannualPeriods?.length) {
      return ask(
        subStep,
        "Periode rilis mana yang ingin dilihat?",
        dim.semiannualPeriods.map((p, idx) => ({
          label: p,
          value: p,
          recommended: idx === 0,
        })),
        { gridColumns: 2 },
      );
    }
    if (state.frequency === "bulan") {
      return ask(
        subStep,
        "Bulan apa?",
        months.map((m) => ({ label: m, value: m })),
        { gridColumns: 3 },
      );
    }
  }

  // Langkah 5: Dasar / Basis perhitungan (m-to-m / y-on-y / y-to-d, q-to-q / c-to-c, ADHB / ADHK)
  if (dim.basisChoices?.length && !state.basis && !state.latest) {
    const basisDescriptions: Record<string, string> = {
      "y-on-y": "Perbandingan terhadap periode yang sama tahun lalu",
      "m-to-m": "Perbandingan terhadap bulan sebelumnya",
      "y-to-d": "Kumulatif sejak Desember tahun lalu",
      "q-to-q": "Perbandingan terhadap triwulan sebelumnya",
      "c-to-c": "Kumulatif sejak awal tahun terhadap periode sama tahun lalu",
      "ADHB (Harga Berlaku)": "Nilai nominal harga tahun berjalan, cocok untuk melihat struktur ekonomi",
      "ADHK (Harga Konstan)": "Nilai riil tanpa inflasi, cocok untuk pertumbuhan ekonomi",
    };
    return ask(
      totalSteps,
      dim.basisQuestion ?? "Pilih dasar perhitungan yang diinginkan",
      dim.basisChoices.map((choice, idx) => ({
        label: choice,
        value: choice,
        description: basisDescriptions[choice],
        recommended: idx === 0,
      })),
    );
  }

  return state.frequency === "triwulan" && dim.quarterlyUsesMonthlyData
    ? `${summary} per bulan selama triwulan tersebut`
    : summary;
}
