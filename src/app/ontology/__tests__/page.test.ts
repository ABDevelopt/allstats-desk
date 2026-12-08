import { describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";

vi.mock("@/components/OntologyExplorer", () => ({
  OntologyExplorer: (props: Record<string, unknown>) => props,
}));

import OntologyPage from "../page";

describe("/ontology SSR page deep-linking and catalog wiring", () => {
  it("passes valid deep-link searchParams, concept graph, and classification summaries to OntologyExplorer", async () => {
    const element = (await OntologyPage({
      searchParams: Promise.resolve({
        tab: "graph",
        concept: "bps:inflasi",
        q: "  inflasi kalimantan  ",
      }),
    })) as ReactElement<Record<string, unknown>>;

    expect(element.props.initialTab).toBe("graph");
    expect(element.props.initialConceptId).toBe("bps:inflasi");
    expect(element.props.initialQuery).toBe("inflasi kalimantan");
    expect(Array.isArray(element.props.nodes)).toBe(true);
    expect((element.props.nodes as unknown[]).length).toBeGreaterThan(20);
    expect(Array.isArray(element.props.edges)).toBe(true);
    expect((element.props.edges as unknown[]).length).toBeGreaterThan(20);
  });

  it("maps legacy ?tab=standards alias to search and drops unknown concept IDs", async () => {
    const element = (await OntologyPage({
      searchParams: Promise.resolve({
        tab: "standards",
        concept: "bps:tidak_ada",
      }),
    })) as ReactElement<Record<string, unknown>>;

    expect(element.props.initialTab).toBe("search");
    expect(element.props.initialConceptId).toBeUndefined();
  });
});
