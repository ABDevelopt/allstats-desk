import {
  BPS_ONTOLOGY_CONCEPTS,
  getDimensionProfileForConcept,
  getDisseminationBySurveyQuery,
  getDisseminationForConcept,
  resolveBpsOntology,
} from "./index";
import { resolveLocalDomainFromQuery } from "../domain-resolver";
import { inflationBasis, subperiod } from "@/lib/agent/comparison-period";
import type { AgentOntologyLink, AgentResponsePayload } from "../types";
import type { ConversationWorkingMemory } from "@/lib/security/history-token";

type Pending = NonNullable<ConversationWorkingMemory["pendingData"]>;

const byId = (id?: string) => BPS_ONTOLOGY_CONCEPTS.find((c) => c.id === id);
const months =
  "Januari Februari Maret April Mei Juni Juli Agustus September Oktober November Desember".split(
    " ",
  );

const sourceQuestion =
  /\b(sumber(?:nya)?|hasil survei|dari survei|survei apa|survei mana|survei apa saja|publikasi apa|publikasi mana|diterbitkan|dipublikasikan|tabel apa|tabel mana|indikator apa|cari(?:nya)? di mana|nyarinya|di mana (?:cari|mencari|bisa|saya)|dapat dari mana|ada di mana|tersedia di mana)\b/i;

const reply = (
  answer: string,
  activeTopic: string,
  relatedConcepts?: AgentOntologyLink[],
): AgentResponsePayload => ({
  answer,
  mode: "fallback",
  tables: [],
  charts: [],
  resources: [],
  sources: [],
  toolsCalled: [],
  workingMemory: { activeTopic },
  ...(relatedConcepts?.length ? { relatedConcepts } : {}),
});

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

export function guideDataRequest(
  raw: string,
  memory?: ConversationWorkingMemory | null,
): AgentResponsePayload | string | undefined {
  const q = raw.trim().replace(/\bdimana\b/gi, "di mana").replace(/[?!.]+$/, "").trim();
  if (
    !q ||
    q.startsWith("/") ||
    /\b(?:bandingkan|perbandingan|vs|versus|bedanya|apa itu|definisi|jelaskan)\b/i.test(q)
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
  const domain = resolveLocalDomainFromQuery(q).domain;
  const year = q.match(/\b(?:19|20)\d{2}\b/)?.[0];

  // 1. Peta Survei -> Indikator -> Seri Publikasi/BRS -> Pola Tabel
  if (
    sourceQuestion.test(q) ||
    (survey &&
      !year &&
      domain.domain_id === "all" &&
      !/\b(?:unduh|pdf|terbaru|cari publikasi)\b/i.test(q))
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
      );
    }

    return reply(
      "Data atau survei apa yang Anda maksud? Misalnya: inflasi, kemiskinan, PDRB, TPT, Sakernas, atau Susenas.",
      "",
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

  const hasClarificationSignal = Boolean(
    year ||
      part ||
      latest ||
      basis ||
      monthly ||
      quarterly ||
      semiannual ||
      annual ||
      domain.domain_id !== "all",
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

  const ask = (question: string, choices: string[]): AgentResponsePayload => ({
    ...reply(`**${summary}**\n\n${question}`, concept.prefLabel, toOntologyLink(concept.id)),
    workingMemory: { activeTopic: concept.prefLabel, pendingData: state },
    choices,
  });

  // Langkah 1: Wilayah
  if (!state.region) {
    return ask(
      `Wilayah mana yang Anda butuhkan? Pilih nasional atau ketik nama provinsi, kabupaten, atau kota. (Cakupan: ${dim.regionScope}.)`,
      ["Indonesia", "Indonesia terbaru"],
    );
  }

  // Langkah 2: Periodisitas (bila konsep punya >1 pilihan frekuensi)
  if (dim.frequencies.length > 1 && !state.frequency && !state.latest) {
    if (concept.id === "bps:inflasi") {
      return ask(
        "Pilih periode inflasi. Tahunan membandingkan bulan yang sama dengan tahun lalu. Triwulanan menampilkan tiga bulan.",
        ["Bulanan", "Triwulanan", "Tahunan (y-on-y)", "Terbaru"],
      );
    }
    if (concept.id === "bps:ihk") {
      return ask("Data per bulan atau rangkaian tiga bulan dalam satu triwulan?", [
        "Bulanan",
        "Triwulanan",
        "Terbaru",
      ]);
    }
    if (dim.frequencies.includes("quarterly")) {
      return ask("Pilih periode data: triwulanan atau tahunan?", [
        "Triwulanan",
        "Tahunan",
        "Terbaru",
      ]);
    }
    if (dim.frequencies.includes("semiannual")) {
      const subLabel = dim.semiannualPeriods?.join("/") ?? "Semesteran";
      return ask(`Pilih periode rilis: semesteran (${subLabel}) atau tahunan?`, [
        "Semesteran",
        "Tahunan",
        "Terbaru",
      ]);
    }
    return ask("Pilih periode data: bulanan atau tahunan?", [
      "Bulanan",
      "Tahunan",
      "Terbaru",
    ]);
  }

  // Langkah 3: Tahun
  if (!state.year && !state.latest) {
    const now = new Date().getFullYear();
    return ask("Tahun berapa?", [String(now), String(now - 1), String(now - 2), "Terbaru"]);
  }

  // Langkah 4: Subperiode (Bulan / Triwulan / Semester)
  if (!state.period && !state.latest && state.frequency !== "tahun") {
    if (state.frequency === "triwulan") {
      const hint = dim.quarterlyUsesMonthlyData
        ? "Triwulan berapa? Saya akan mencari data bulanan dalam triwulan tersebut."
        : "Triwulan berapa?";
      return ask(hint, ["Triwulan I", "Triwulan II", "Triwulan III", "Triwulan IV"]);
    }
    if (state.frequency === "semester" && dim.semiannualPeriods?.length) {
      return ask("Periode rilis mana?", dim.semiannualPeriods);
    }
    if (state.frequency === "bulan") {
      return ask("Bulan apa?", months);
    }
  }

  // Langkah 5: Dasar / Basis perhitungan (m-to-m / y-on-y / y-to-d, q-to-q / c-to-c, ADHB / ADHK)
  if (dim.basisChoices?.length && !state.basis && !state.latest) {
    return ask(
      dim.basisQuestion ?? "Pilih dasar perhitungan yang diinginkan:",
      dim.basisChoices,
    );
  }

  return state.frequency === "triwulan" && dim.quarterlyUsesMonthlyData
    ? `${summary} per bulan selama triwulan tersebut`
    : summary;
}
