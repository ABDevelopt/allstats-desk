import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(__dirname, "../../..");

/** Berkas yang sah mendefinisikan bilah atas atau token gaya. */
const HEADER_ALLOWLIST = new Set([
  path.join("components", "AppHeader.tsx"),
  path.join("app", "page.tsx"), // beranda: varian landing dengan header adaptif
]);

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "__tests__" || entry.name === "node_modules") continue;
      walk(full, out);
    } else if (entry.name.endsWith(".tsx")) {
      out.push(full);
    }
  }
  return out;
}

const uiFiles = [...walk(path.join(SRC, "app")), ...walk(path.join(SRC, "components"))];
const rel = (f: string) => path.relative(SRC, f);
const fileCache = new Map<string, string>();
const read = (f: string) => {
  const hit = fileCache.get(f);
  if (hit !== undefined) return hit;
  const content = fs.readFileSync(f, "utf8");
  fileCache.set(f, content);
  return content;
};

describe("Konsistensi gaya antarmuka (src/lib/ui/styles.ts)", () => {
  it("tidak ada <header> buatan sendiri di luar AppHeader dan beranda", () => {
    const offenders = uiFiles
      .filter((f) => !HEADER_ALLOWLIST.has(rel(f)))
      .filter((f) => {
        const text = read(f);
        return /<header[\s>]/.test(text) || /sticky\s+top-0[^"`']*bg-\[#002b6a\]/.test(text);
      })
      .map(rel);
    expect(offenders, `Pakai <AppHeader> dari @/components/AppHeader: ${offenders.join(", ")}`).toEqual([]);
  });

  it("token gaya tidak didefinisikan ulang secara lokal", () => {
    const tokenDecl =
      /^\s*const\s+(PANEL|PANEL_LIST|INPUT|BTN_PRIMARY|BTN_NEUTRAL|CHIP_ON|CHIP_OFF|FOCUS)\s*=\s*["'`]/m;
    const offenders = uiFiles.filter((f) => tokenDecl.test(read(f))).map(rel);
    expect(offenders, `Impor dari @/lib/ui/styles: ${offenders.join(", ")}`).toEqual([]);
  });

  it("setiap halaman rute selain beranda memakai AppHeader (langsung atau lewat komponennya)", () => {
    const pages = walk(path.join(SRC, "app")).filter(
      (f) => path.basename(f) === "page.tsx" && rel(f) !== path.join("app", "page.tsx"),
    );
    expect(pages.length).toBeGreaterThan(0);

    const missing = pages.filter((page) => {
      const text = read(page);
      if (text.includes("AppHeader")) return false;
      const imports = [...text.matchAll(/from\s+["']@\/components\/([\w-]+)["']/g)].map((m) => m[1]);
      return !imports.some((name) => {
        const candidate = path.join(SRC, "components", `${name}.tsx`);
        return fs.existsSync(candidate) && read(candidate).includes("AppHeader");
      });
    });
    expect(missing.map(rel), "Halaman baru wajib memakai <AppHeader>").toEqual([]);
  });
});
