import { ViewTransition } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import {
  HEADER_BTN,
  PAGE_BG,
  PAGE_MAIN_PADDING,
  PAGE_WIDTH,
  PANEL,
} from "@/lib/ui/styles";

export default function OntologyLoading() {
  return (
    <div className={PAGE_BG}>
      <AppHeader
        subtitle="Knowledge Graph Statistik"
        navLabel="Navigasi knowledge graph"
        homeTransitionTypes={["from-ontology"]}
      >
        <Link href="/" transitionTypes={["from-ontology"]} className={HEADER_BTN}>
          <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="hidden sm:inline">Pencarian</span>
          <span className="sr-only sm:hidden">Kembali ke pencarian</span>
        </Link>
      </AppHeader>

      <ViewTransition
        enter={{ "to-ontology": "vt-nav-forward", default: "none" }}
        exit="vt-reveal"
        default="none"
      >
        <div className="allstats-page-enter flex flex-1 flex-col">
          <main
            aria-busy="true"
            aria-label="Memuat knowledge graph statistik BPS"
            className={`mx-auto w-full flex-1 ${PAGE_WIDTH.wide} space-y-6 sm:space-y-8 ${PAGE_MAIN_PADDING}`}
          >
            <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
              <div className="max-w-2xl space-y-2.5">
                <div className="allstats-skeleton h-8 w-64 rounded-[10px] sm:h-10 sm:w-80" />
                <div className="allstats-skeleton h-4 w-72 rounded-[8px] sm:w-96" />
              </div>

              <div className="flex gap-2">
                <div className="allstats-skeleton h-11 w-28 rounded-[10px]" />
                <div className="allstats-skeleton h-11 w-28 rounded-[10px]" />
                <div className="allstats-skeleton h-11 w-24 rounded-[10px]" />
                <div className="allstats-skeleton h-11 w-24 rounded-[10px]" />
              </div>
            </div>

            <div className={`${PANEL} space-y-4 p-5 sm:p-6`}>
              <div className="flex flex-wrap gap-3 sm:gap-4">
                <div className="allstats-skeleton h-[46px] min-w-[220px] flex-1 rounded-[12px]" />
                <div className="allstats-skeleton h-[46px] w-full rounded-[12px] sm:w-52" />
              </div>
              <div className="flex gap-2">
                <div className="allstats-skeleton h-11 w-20 rounded-[10px]" />
                <div className="allstats-skeleton h-11 w-32 rounded-[10px]" />
                <div className="allstats-skeleton h-11 w-32 rounded-[10px]" />
                <div className="allstats-skeleton h-11 w-24 rounded-[10px]" />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:gap-6">
              <div className={`${PANEL} overflow-hidden lg:col-span-8`}>
                <div className="allstats-skeleton h-[420px] w-full sm:h-[560px]" />
                <div className="border-t border-neutral-200/70 px-5 py-3.5 dark:border-neutral-700/75">
                  <div className="allstats-skeleton h-4 w-56 rounded-[6px]" />
                </div>
              </div>
              <div className={`${PANEL} space-y-4 p-6 sm:p-7 lg:col-span-4`}>
                <div className="allstats-skeleton h-4 w-36 rounded-[6px]" />
                <div className="allstats-skeleton h-7 w-52 rounded-[8px]" />
                <div className="allstats-skeleton h-20 w-full rounded-[10px]" />
                <div className="allstats-skeleton h-28 w-full rounded-[12px]" />
              </div>
            </div>
          </main>
        </div>
      </ViewTransition>
    </div>
  );
}
