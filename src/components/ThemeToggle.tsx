"use client";

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Moon, Sun } from "lucide-react";
import { EMIL_EASE } from "@/lib/motion";

type Theme = "light" | "dark";

interface ThemeToggleProps {
  variant?: "navy" | "adaptive";
}

function applyRootTheme(root: HTMLElement, nextTheme: Theme): void {
  if (nextTheme === "dark") {
    root.classList.add("dark");
    root.setAttribute("data-theme", "dark");
  } else {
    root.classList.remove("dark");
    root.setAttribute("data-theme", "light");
  }
}

export function ThemeToggle({ variant = "navy" }: ThemeToggleProps) {
  const [theme, setTheme] = useState<Theme>("light");
  const [mounted, setMounted] = useState(false);
  const prefersReducedMotion = useReducedMotion();
  const fallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const isDark =
      document.documentElement.classList.contains("dark") ||
      document.documentElement.getAttribute("data-theme") === "dark";
    setTheme(isDark ? "dark" : "light");
    setMounted(true);

    return () => {
      if (fallbackTimerRef.current) {
        clearTimeout(fallbackTimerRef.current);
      }
    };
  }, []);

  const toggleTheme = () => {
    const nextTheme: Theme = theme === "dark" ? "light" : "dark";
    const root = document.documentElement;

    try {
      localStorage.setItem("bps-theme", nextTheme);
    } catch {
      // Ignore storage write errors in restricted browsing modes
    }

    try {
      const host = window.location.hostname;
      const isShared = host === "bpsppu.com" || host.endsWith(".bpsppu.com");
      const parts = [
        `bpsppu_theme=${nextTheme}`,
        "Path=/",
        "Max-Age=31536000",
        "SameSite=Lax",
      ];
      if (isShared) parts.push("Domain=.bpsppu.com");
      if (window.location.protocol === "https:") parts.push("Secure");
      document.cookie = parts.join("; ");
    } catch {
      // Ignore cookie write errors in restricted browsing modes
    }

    if (prefersReducedMotion) {
      applyRootTheme(root, nextTheme);
      setTheme(nextTheme);
      return;
    }

    const docWithVt = document as Document & {
      startViewTransition?: (cb: () => void) => { finished: Promise<void> };
    };

    if (typeof docWithVt.startViewTransition === "function") {
      root.setAttribute("data-theme-switching", "true");
      try {
        const vt = docWithVt.startViewTransition(() => {
          applyRootTheme(root, nextTheme);
          flushSync(() => {
            setTheme(nextTheme);
          });
        });
        void vt.finished.finally(() => {
          root.removeAttribute("data-theme-switching");
        });
        return;
      } catch {
        root.removeAttribute("data-theme-switching");
      }
    }

    // Fallback for browsers without View Transitions API: smooth CSS color fade
    if (fallbackTimerRef.current) {
      clearTimeout(fallbackTimerRef.current);
    }
    root.classList.add("theme-transitioning");
    applyRootTheme(root, nextTheme);
    setTheme(nextTheme);
    fallbackTimerRef.current = setTimeout(() => {
      root.classList.remove("theme-transitioning");
      fallbackTimerRef.current = null;
    }, 380);
  };

  const isDark = theme === "dark";
  const isAdaptive = variant === "adaptive";
  const btnTone = isAdaptive
    ? "text-[var(--text-primary)] hover:bg-black/5 dark:text-white dark:hover:bg-white/12"
    : "text-white hover:bg-white/12 hover:text-white";
  const iconTone = isAdaptive
    ? "text-[var(--text-primary)] dark:text-white"
    : "text-white";

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? "Beralih ke mode terang" : "Beralih ke mode gelap"}
      title={isDark ? "Beralih ke mode terang" : "Beralih ke mode gelap"}
      className={`inline-flex h-11 w-11 items-center justify-center rounded-[10px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0093dd] ${btnTone}`}
    >
      {mounted ? (
        <AnimatePresence mode="wait" initial={false}>
          {isDark ? (
            <motion.span
              key="sun"
              initial={prefersReducedMotion ? false : { opacity: 0, rotate: -45, scale: 0.72 }}
              animate={{ opacity: 1, rotate: 0, scale: 1 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, rotate: 45, scale: 0.72 }}
              transition={{ duration: prefersReducedMotion ? 0.01 : 0.22, ease: EMIL_EASE }}
              className="inline-flex items-center justify-center"
            >
              <Sun className={`h-5 w-5 ${iconTone}`} aria-hidden="true" />
            </motion.span>
          ) : (
            <motion.span
              key="moon"
              initial={prefersReducedMotion ? false : { opacity: 0, rotate: 45, scale: 0.72 }}
              animate={{ opacity: 1, rotate: 0, scale: 1 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, rotate: -45, scale: 0.72 }}
              transition={{ duration: prefersReducedMotion ? 0.01 : 0.22, ease: EMIL_EASE }}
              className="inline-flex items-center justify-center"
            >
              <Moon className={`h-5 w-5 ${iconTone}`} aria-hidden="true" />
            </motion.span>
          )}
        </AnimatePresence>
      ) : (
        <Moon className={`h-5 w-5 opacity-75 ${iconTone}`} aria-hidden="true" />
      )}
    </button>
  );
}
