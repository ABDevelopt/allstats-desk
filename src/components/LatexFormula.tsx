"use client";

import "katex/dist/katex.min.css";
import { useMemo, useState } from "react";
import { Check, Copy } from "lucide-react";
import { renderLatexFormula } from "@/lib/bps/ontology/latex";
import { FOCUS } from "@/lib/ui/styles";

interface LatexFormulaProps {
  formula: string;
  displayMode?: boolean;
  label?: string;
  showCopy?: boolean;
  variant?: "surface" | "bubble";
  className?: string;
}

/**
 * Renders an inline KaTeX math formula (`$...$` / `\(...\)`) using surrounding text color.
 */
export function InlineLatexFormula({
  formula,
  className = "",
}: {
  formula: string;
  className?: string;
}) {
  const rendered = useMemo(
    () => renderLatexFormula(formula, { displayMode: false }),
    [formula],
  );

  if (!rendered.valid || !rendered.html) {
    return <>{formula}</>;
  }

  return (
    <span
      role="math"
      aria-label={rendered.cleanTex}
      className={`inline-block align-baseline text-current [&_.katex]:text-[0.98em] ${className}`}
      dangerouslySetInnerHTML={{ __html: rendered.html }}
    />
  );
}

/**
 * Renders a sanitized KaTeX math formula with accessible MathML output,
 * horizontal overflow safety, and optional copy-to-clipboard action.
 */
export function LatexFormula({
  formula,
  displayMode = true,
  label,
  showCopy = true,
  variant = "surface",
  className = "",
}: LatexFormulaProps) {
  const [copied, setCopied] = useState(false);

  const rendered = useMemo(
    () => renderLatexFormula(formula, { displayMode }),
    [formula, displayMode],
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(rendered.cleanTex);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard denials
    }
  };

  const isBubble = variant === "bubble";

  if (!rendered.valid || !rendered.html) {
    return (
      <code
        className={`block rounded-[8px] px-3 py-2 font-mono text-xs ${
          isBubble
            ? "bg-white/10 text-white"
            : "bg-[var(--bg-surface)] text-[var(--text-primary)]"
        }`}
      >
        {rendered.cleanTex || formula}
      </code>
    );
  }

  return (
    <div
      className={`rounded-[10px] px-3.5 py-2.5 ${
        isBubble ? "bg-white/10 text-white" : "bg-[var(--bg-surface)]"
      } ${className}`}
    >
      {(label || showCopy) && (
        <div className="mb-1 flex items-center justify-between gap-2">
          <span
            className={`text-[11px] font-medium ${
              isBubble ? "text-white/80" : "text-[var(--text-secondary)]"
            }`}
          >
            {label ?? "Rumus"}
          </span>
          {showCopy && (
            <button
              type="button"
              onClick={() => void handleCopy()}
              aria-label="Salin sintaks LaTeX"
              title="Salin sintaks LaTeX"
              className={`inline-flex min-h-[32px] cursor-pointer items-center gap-1 rounded-[7px] px-2 text-[11px] font-medium transition ${
                isBubble
                  ? "text-white/85 hover:bg-white/15 hover:text-white"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
              } ${FOCUS}`}
            >
              {copied ? (
                <>
                  <Check
                    className={`h-3 w-3 ${isBubble ? "text-lime-300" : "text-[#27630a] dark:text-lime-300"}`}
                    aria-hidden="true"
                  />
                  <span className={isBubble ? "text-lime-300" : "text-[#27630a] dark:text-lime-300"}>
                    Tersalin
                  </span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" aria-hidden="true" />
                  <span>Salin</span>
                </>
              )}
            </button>
          )}
        </div>
      )}

      <div
        role="math"
        aria-label={rendered.cleanTex}
        className={`overflow-x-auto py-1 [&_.katex-display]:my-1 [&_.katex]:text-[0.95rem] sm:[&_.katex]:text-[1.02rem] ${
          isBubble ? "text-white" : "text-[var(--text-primary)]"
        }`}
        dangerouslySetInnerHTML={{ __html: rendered.html }}
      />
    </div>
  );
}
