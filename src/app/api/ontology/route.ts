import { NextResponse } from "next/server";
import { z } from "zod";
import {
  exportOntologyAsSkosJsonLd,
  exportOntologyAsTurtle,
  getOntologyStats,
  resolveBpsOntology,
} from "@/lib/bps/ontology";
import {
  getOntologyClassificationSummary,
  getOntologyStoreStats,
  listOntologyRecordsFromStore,
  lookupBpsKnowledge,
  resolveBpsClassification,
} from "@/lib/bps/ontology/sqlite-store";
import { checkRateLimit } from "@/lib/security/rate-limit";

export const runtime = "nodejs";

const MIN_LIMIT = 1;
const MAX_LIMIT = 100;
const MIN_OFFSET = 0;
const MAX_OFFSET = 50_000;

const ontologyQuerySchema = z.object({
  q: z.string().trim().max(300).optional(),
  code: z.string().trim().max(64).optional(),
  scheme: z
    .string()
    .trim()
    .toLowerCase()
    .max(40)
    .regex(/^[a-z0-9_-]+$/)
    .optional(),
  tier: z.enum(["core", "standard", "classification", "all"]).default("core"),
  stats: z.boolean().default(false),
  summary: z.boolean().default(false),
  format: z.string().trim().toLowerCase().max(24).default("jsonld"),
  download: z.boolean().default(false),
  limit: z.number().int().min(MIN_LIMIT).max(MAX_LIMIT).optional(),
  offset: z.number().int().min(MIN_OFFSET).max(MAX_OFFSET).default(0),
});

function parseCappedInt(
  raw: string | null,
  min: number,
  max: number,
): number | undefined {
  if (raw === null || raw.trim() === "") return undefined;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return undefined;
  return Math.min(max, Math.max(min, parsed));
}

function getPublicOntologyStoreStats() {
  const { sqlitePath: _omitSqlitePath, ...publicStats } = getOntologyStoreStats();
  void _omitSqlitePath;
  return publicStats;
}

/**
 * GET /api/ontology
 *
 * Modes:
 * - `?stats=1`                            -> Combined Tier 0 + SQLite Tier 1/2 statistics
 * - `?code=<code>[&scheme=<scheme>]`      -> XKOS classification exact/prefix lookup (KBLI 2025, KBJI 2026, HS)
 * - `?q=<query>[&tier=core|standard|classification|all][&scheme=<scheme>]`
 *                                         -> Query resolution (default includes Tier 0 + optional Tier 1/2 knowledge)
 * - `?tier=standard|classification|all`   -> Paginated listing from SQLite warehouse (`?limit=&offset=&scheme=`)
 * - `?format=turtle|ttl`                  -> Export Tier 0 ontology in W3C SKOS RDF Turtle
 * - `?format=jsonld` (default, tier=core) -> Export Tier 0 ontology in W3C SKOS JSON-LD
 * - `?download=1`                         -> Attach Content-Disposition for file download
 */
export async function GET(req: Request): Promise<NextResponse> {
  const rateLimitRes = await checkRateLimit(req, "ontology");
  if (rateLimitRes) return rateLimitRes;

  const { searchParams } = new URL(req.url);
  const rawQuery = searchParams.get("q")?.trim() || undefined;
  const rawCode = searchParams.get("code")?.trim() || undefined;
  const rawScheme = searchParams.get("scheme")?.trim().toLowerCase() || undefined;
  const rawTier = (searchParams.get("tier") ?? "core").trim().toLowerCase() || "core";
  const rawFormat = (searchParams.get("format") ?? "jsonld").trim().toLowerCase() || "jsonld";

  const parsed = ontologyQuerySchema.safeParse({
    q: rawQuery,
    code: rawCode,
    scheme: rawScheme,
    tier: rawTier,
    stats: searchParams.get("stats") === "1",
    summary: searchParams.get("summary") === "1",
    format: rawFormat,
    download: searchParams.get("download") === "1",
    limit: parseCappedInt(searchParams.get("limit"), MIN_LIMIT, MAX_LIMIT),
    offset: parseCappedInt(searchParams.get("offset"), MIN_OFFSET, MAX_OFFSET) ?? 0,
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Parameter kueri ontologi tidak valid." },
      { status: 400 },
    );
  }

  const {
    q: query,
    code,
    scheme,
    tier,
    stats: statsOnly,
    summary,
    format,
    download,
    limit,
    offset,
  } = parsed.data;

  if (statsOnly) {
    return NextResponse.json(getPublicOntologyStoreStats(), {
      headers: { "Cache-Control": "public, max-age=300" },
    });
  }

  if (summary) {
    return NextResponse.json(
      {
        stats: getPublicOntologyStoreStats(),
        ...getOntologyClassificationSummary(),
      },
      { headers: { "Cache-Control": "public, max-age=300" } },
    );
  }

  if (code) {
    const classResult = resolveBpsClassification(code, {
      scheme,
      limit: limit ?? 15,
      includeHierarchy: true,
    });
    return NextResponse.json(classResult, {
      headers: { "Cache-Control": "public, max-age=300" },
    });
  }

  if (query) {
    if (tier === "classification") {
      const classResult = resolveBpsClassification(query, {
        scheme,
        limit: limit ?? 10,
        includeHierarchy: true,
      });
      return NextResponse.json(classResult, {
        headers: { "Cache-Control": "public, max-age=300" },
      });
    }

    const resolved = resolveBpsOntology(query, { maxMatches: 4 });
    const includeExtended = tier === "standard" || tier === "all" || Boolean(scheme);
    const knowledge = includeExtended
      ? lookupBpsKnowledge(query, {
          limit: Math.min(limit ?? 10, 20),
          tiers: tier === "standard" ? [1] : [0, 1, 2],
          schemes: scheme ? [scheme] : undefined,
          includeTier0: tier !== "standard",
        })
      : null;

    const classification =
      tier === "all" || (scheme && ["kbli2025", "kbli2020", "kbji2026", "hs"].includes(scheme))
        ? resolveBpsClassification(query, { scheme, limit: 6 })
        : null;

    return NextResponse.json(
      {
        query,
        tier,
        stats: getOntologyStats(),
        storeStats: includeExtended ? getPublicOntologyStoreStats() : undefined,
        activated: resolved.activated,
        expandedKeywords: resolved.expandedKeywords,
        matches: resolved.matches.map((m) => ({
          id: m.concept.id,
          domain: m.concept.domain,
          prefLabel: m.concept.prefLabel,
          acronyms: m.concept.acronyms,
          score: m.score,
          matchType: m.matchType,
          matchedPhrase: m.matchedPhrase,
          catalogKeywords: m.concept.catalogKeywords,
          plainDefinition: m.concept.plainDefinition,
          disambiguation: m.concept.disambiguation ?? null,
          sourceSurvey: m.concept.sourceSurvey ?? null,
          unit: m.concept.unit ?? null,
        })),
        relatedConcepts: resolved.relatedConcepts.map((r) => ({
          id: r.id,
          prefLabel: r.prefLabel,
          acronyms: r.acronyms,
        })),
        ...(knowledge ? { knowledgeRecords: knowledge.records, storeAvailable: knowledge.storeAvailable } : {}),
        ...(classification ? { classification } : {}),
      },
      {
        headers: {
          "Cache-Control": "public, max-age=300",
        },
      },
    );
  }

  if (tier === "standard" || tier === "classification" || tier === "all") {
    const listed = listOntologyRecordsFromStore({
      tier,
      scheme,
      limit: limit ?? 50,
      offset,
    });
    return NextResponse.json(
      {
        tier,
        scheme: scheme ?? null,
        ...listed,
      },
      {
        headers: { "Cache-Control": "public, max-age=600" },
      },
    );
  }

  if (format === "turtle" || format === "ttl") {
    const ttl = exportOntologyAsTurtle();
    const headers: Record<string, string> = {
      "Content-Type": "text/turtle; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    };
    if (download) {
      headers["Content-Disposition"] = 'attachment; filename="bps-ontology.ttl"';
    }
    return new NextResponse(ttl, { status: 200, headers });
  }

  if (format !== "jsonld" && format !== "json") {
    return NextResponse.json(
      { error: "Parameter 'format' harus bernilai 'jsonld', 'json', 'turtle', atau 'ttl'." },
      { status: 400 },
    );
  }

  const payload = exportOntologyAsSkosJsonLd();
  const headers: Record<string, string> = {
    "Content-Type": "application/ld+json; charset=utf-8",
    "Cache-Control": "public, max-age=3600",
  };
  if (download) {
    headers["Content-Disposition"] = 'attachment; filename="bps-ontology.jsonld"';
  }
  return new NextResponse(JSON.stringify(payload, null, 2), {
    status: 200,
    headers,
  });
}
