"use client";

import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";

type Theme = "light" | "dark";

interface ThemeToggleProps {
  variant?: "navy" | "adaptive";
}

export function ThemeToggle({ variant = "navy" }: ThemeToggleProps) {
  const [theme, setTheme] = useState<Theme>("light");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const isDark =
      document.documentElement.classList.contains("dark") ||
      document.documentElement.getAttribute("data-theme") === "dark";
    setTheme(isDark ? "dark" : "light");
    setMounted(true);
  }, []);

  const toggleTheme = () => {
    const nextTheme: Theme = theme === "dark" ? "light" : "dark";
    setTheme(nextTheme);

    const root = document.documentElement;
    if (nextTheme === "dark") {
      root.classList.add("dark");
      root.setAttribute("data-theme", "dark");
    } else {
      root.classList.remove("dark");
      root.setAttribute("data-theme", "light");
    }

    try {
      localStorage.setItem("bps-theme", nextTheme);
    } catch {
      // Ignore storage write errors in restricted browsing modes
    }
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
        isDark ? (
          <Sun className={`h-5 w-5 ${iconTone}`} aria-hidden="true" />
        ) : (
          <Moon className={`h-5 w-5 ${iconTone}`} aria-hidden="true" />
        )
      ) : (
        <Moon className={`h-5 w-5 opacity-75 ${iconTone}`} aria-hidden="true" />
      )}
    </button>
  );
}
