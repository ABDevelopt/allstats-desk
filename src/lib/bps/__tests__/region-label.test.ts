import { describe, expect, it } from "vitest";
import { formatRegionLabel } from "../region-label";

describe("formatRegionLabel", () => {
  it("formats national, all-region, and provincial codes into human-readable Indonesian region labels", () => {
    expect(formatRegionLabel("all")).toBe("Semua Wilayah");
    expect(formatRegionLabel("all", "Semua Domain BPS")).toBe("Semua Wilayah");
    expect(formatRegionLabel("0000")).toBe("Pusat / Nasional");
    expect(formatRegionLabel("0000", "Indonesia")).toBe("Pusat / Nasional");
    expect(formatRegionLabel("0000", "Pusat")).toBe("Pusat / Nasional");
    expect(formatRegionLabel("3300")).toBe("Jawa Tengah");
    expect(formatRegionLabel("6400")).toBe("Kalimantan Timur");
    expect(formatRegionLabel("6409", "Kabupaten Penajam Paser Utara")).toBe(
      "Kabupaten Penajam Paser Utara",
    );
  });

  it("strips legacy 'Domain' prefixes and trailing 4-digit domain codes", () => {
    expect(formatRegionLabel("6400", "Kalimantan Timur (6400)")).toBe(
      "Kalimantan Timur",
    );
    expect(formatRegionLabel("3300", "Domain 3300")).toBe("Jawa Tengah");
    expect(formatRegionLabel("3399")).toBe("Jawa Tengah");
    expect(formatRegionLabel(undefined, undefined)).toBe("Wilayah Indonesia");
  });
});
