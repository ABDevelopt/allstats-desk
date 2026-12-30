"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { MotionConfig } from "motion/react";
import { Toaster } from "sonner";
import { AlertTriangle, CheckCircle2, Info, Loader2 } from "lucide-react";
import { CommandPalette } from "./CommandPalette";

interface AppProvidersProps {
  children: ReactNode;
}

/**
 * Root client providers configuring reduced-motion-safe Framer Motion defaults,
 * the global Command Palette (Ctrl+K), and neutral monochrome Sonner toast notifications.
 */
export function AppProviders({ children }: AppProvidersProps) {
  const pathname = usePathname();
  const lastTrackedPathRef = useRef<string | null>(null);

  useEffect(() => {
    if (!pathname || pathname === "/admin" || pathname.startsWith("/admin/")) return;
    if (lastTrackedPathRef.current === pathname) return;
    lastTrackedPathRef.current = pathname;

    void fetch("/api/telemetry/visit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        path: pathname,
        referrer: typeof document !== "undefined" ? document.referrer || undefined : undefined,
      }),
      keepalive: true,
    }).catch(() => undefined);
  }, [pathname]);

  return (
    <MotionConfig reducedMotion="user">
      {children}
      <CommandPalette />
      <Toaster
        position="bottom-right"
        gap={12}
        visibleToasts={3}
        icons={{
          success: (
            <CheckCircle2
              className="h-4 w-4 text-[#27630a] dark:text-lime-300"
              aria-hidden="true"
            />
          ),
          error: (
            <AlertTriangle
              className="h-4 w-4 text-[#9e4700] dark:text-orange-300"
              aria-hidden="true"
            />
          ),
          info: (
            <Info
              className="h-4 w-4 text-[#003c80] dark:text-sky-300"
              aria-hidden="true"
            />
          ),
          loading: (
            <Loader2
              className="h-4 w-4 animate-spin text-[#003c80] dark:text-sky-300"
              aria-hidden="true"
            />
          ),
        }}
        toastOptions={{
          duration: 2800,
          classNames: {
            toast:
              "bg-[var(--bg-surface)]! text-[var(--text-primary)]! border-none!",
            title: "text-[var(--text-primary)]!",
            description: "text-[var(--text-secondary)]!",
          },
          style: {
            background: "var(--bg-surface)",
            color: "var(--text-primary)",
            border: "none",
            borderRadius: "12px",
            boxShadow:
              "var(--surface-shadow), 0 10px 26px rgba(0, 0, 0, 0.12)",
            fontSize: "15px",
            fontWeight: 500,
            padding: "14px 16px",
          },
        }}
      />
    </MotionConfig>
  );
}
