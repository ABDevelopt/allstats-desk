import { describe, expect, it } from "vitest";
import {
  ALLSTATS_PRISM_PIECES,
  buildCenteredPrismPieces,
} from "../AllstatsPrism3D";

describe("AllstatsPrism3D geometry", () => {
  it("keeps all 5 brand plates and exact logo colors on the 15x13 grid", () => {
    expect(ALLSTATS_PRISM_PIECES).toHaveLength(5);
    expect(ALLSTATS_PRISM_PIECES.map((p) => p.color)).toEqual([
      "#0094DD",
      "#0094DD",
      "#55CD29",
      "#EB891B",
      "#EB891B",
    ]);

    // Verify exact uniform bar widths (3), slopes (+-2/3), and vertical heights (5, 7, 3, 8, 3)
    const heights = ALLSTATS_PRISM_PIECES.map((p) => {
      const [tl, tr, br, bl] = p.points;
      expect(tr[0] - tl[0]).toBe(3);
      expect(Math.abs((tr[1] - tl[1]) / 3)).toBeCloseTo(2 / 3, 6);
      expect(Math.abs((br[1] - bl[1]) / 3)).toBeCloseTo(2 / 3, 6);
      expect(bl[1] - tl[1]).toBe(br[1] - tr[1]);
      return bl[1] - tl[1];
    });
    expect(heights).toEqual([5, 7, 3, 8, 3]);
  });

  it("centers SVG plates symmetrically in Three.js Y-up coordinates with non-zero area", () => {
    const centered = buildCenteredPrismPieces();
    expect(centered).toHaveLength(5);

    const xs = centered.flatMap((p) => p.localPoints.map(([x]) => p.centerX + x));
    const ys = centered.flatMap((p) => p.localPoints.map(([, y]) => p.centerY + y));

    expect(Math.min(...xs)).toBeCloseTo(-Math.max(...xs), 3);
    expect(Math.min(...ys)).toBeLessThan(0);
    expect(Math.max(...ys)).toBeGreaterThan(0);

    for (const piece of centered) {
      expect(piece.localPoints).toHaveLength(4);
      const meanLocalX = piece.localPoints.reduce((s, [x]) => s + x, 0) / 4;
      const meanLocalY = piece.localPoints.reduce((s, [, y]) => s + y, 0) / 4;
      expect(meanLocalX).toBeCloseTo(0, 6);
      expect(meanLocalY).toBeCloseTo(0, 6);

      // Shoelace area check ensures every plate is non-degenerate
      const area = Math.abs(
        piece.localPoints.reduce((sum, [x1, y1], idx) => {
          const [x2, y2] = piece.localPoints[(idx + 1) % 4];
          return sum + (x1 * y2 - x2 * y1);
        }, 0) / 2,
      );
      expect(area).toBeGreaterThan(0.1);
    }
  });
});
