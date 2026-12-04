#!/usr/bin/env python3
"""
Record interactive Playwright screen-recording demos for Allstats Desk (/help).

Usage:
  python scripts/record-help-demos.py
  python scripts/record-help-demos.py --base-url http://localhost:3050 --scenario demo-tabel-dinamis
"""

from __future__ import annotations

import argparse
import re
import shutil
import sys
import tempfile
import time
from pathlib import Path
from typing import Callable

from playwright.sync_api import Browser, Page, TimeoutError as PlaywrightTimeoutError, sync_playwright

VIEWPORT = {"width": 1280, "height": 720}
DEFAULT_BASE_URL = "http://localhost:3050"
ROOT_DIR = Path(__file__).resolve().parent.parent
OUTPUT_DIR = ROOT_DIR / "public" / "demos"


def log(msg: str) -> None:
    print(f"[record-help-demos] {msg}", flush=True)


def submit_query(page: Page, query_text: str, timeout_ms: int = 15000) -> None:
    """Type a query into either the landing search box or the workspace chat composer and submit."""
    hero_input = page.locator('input[aria-label="Cari data statistik BPS"]')
    chat_textarea = page.locator('textarea[aria-label="Ketik pertanyaan statistik BPS"]')

    if hero_input.count() > 0 and hero_input.first.is_visible():
        log(f"Mengetik kueri di beranda: {query_text!r}")
        hero_input.first.click()
        hero_input.first.fill("")
        hero_input.first.type(query_text, delay=28)
        time.sleep(0.4)
        submit_btn = page.get_by_role("button", name=re.compile(r"Cari Data", re.I))
        submit_btn.wait_for(state="visible", timeout=timeout_ms)
        submit_btn.click()
        return

    log(f"Mengetik kueri di composer workspace: {query_text!r}")
    chat_textarea.first.wait_for(state="visible", timeout=timeout_ms)
    chat_textarea.first.click()
    chat_textarea.first.fill("")
    chat_textarea.first.type(query_text, delay=28)
    time.sleep(0.4)
    send_btn = page.locator('button[aria-label="Kirim pertanyaan"]')
    send_btn.wait_for(state="visible", timeout=timeout_ms)
    send_btn.click()


def wait_for_agent_response(page: Page, timeout_ms: int = 90000) -> None:
    """Wait for the assistant response and result tabs to finish loading."""
    log("Menunggu respons agen dan panel hasil...")
    tablist = page.locator('[role="tablist"][aria-label="Kategori hasil analisis"]')
    tablist.wait_for(state="visible", timeout=timeout_ms)

    composer = page.locator('textarea[aria-label="Ketik pertanyaan statistik BPS"]').first
    composer.wait_for(state="visible", timeout=timeout_ms)

    deadline = time.time() + (timeout_ms / 1000.0)
    while time.time() < deadline:
        shimmer = page.locator(".allstats-shimmer-text")
        progress_bar = page.locator(".allstats-progress-bar")
        is_shimmer_visible = shimmer.count() > 0 and shimmer.first.is_visible()
        is_progress_visible = progress_bar.count() > 0 and progress_bar.first.is_visible()
        is_composer_disabled = composer.is_disabled()
        if not is_shimmer_visible and not is_progress_visible and not is_composer_disabled:
            break
        time.sleep(0.4)

    # Give motion / Recharts transitions time to settle
    time.sleep(1.2)
    log("Respons agen selesai dimuat.")


def safe_click_tab(page: Page, tab_label_regex: str, timeout_ms: int = 10000) -> bool:
    tab = page.get_by_role("tab", name=re.compile(tab_label_regex, re.I)).first
    try:
        tab.wait_for(state="visible", timeout=timeout_ms)
        tab.click()
        time.sleep(0.9)
        return True
    except PlaywrightTimeoutError:
        log(f"Tab '{tab_label_regex}' tidak ditemukan atau belum terlihat.")
        return False


def record_demo_tabel_dinamis(page: Page, poster_path: Path, timeout_ms: int) -> None:
    """Scenario 1: Dynamic table query, optional filter/transpose, Grafik Tren, Unduh menu."""
    submit_query(page, "/dinamis Jumlah penduduk miskin menurut provinsi terbaru", timeout_ms=15000)
    wait_for_agent_response(page, timeout_ms=timeout_ms)

    safe_click_tab(page, r"Tabel Data")
    table = page.locator("#data-table")
    try:
        table.wait_for(state="visible", timeout=15000)
        time.sleep(0.8)
    except PlaywrightTimeoutError:
        log("Peringatan: #data-table belum terlihat, melanjutkan alur.")

    # Capture poster screenshot while loaded table (or chart) is crisp and ready
    if safe_click_tab(page, r"Grafik Tren"):
        try:
            page.locator(".recharts-wrapper svg").first.wait_for(state="visible", timeout=8000)
            time.sleep(1.0)
        except PlaywrightTimeoutError:
            safe_click_tab(page, r"Tabel Data")
            time.sleep(0.6)
    page.screenshot(path=str(poster_path))
    log(f"Poster disimpan: {poster_path.name}")

    safe_click_tab(page, r"Tabel Data")

    # Test table filter/transpose controls if present
    result_panel = page.locator('section[aria-label="Panel Hasil Analisis Statistik BPS"]')

    filter_input = result_panel.locator(
        'input[placeholder*="Filter" i], input[placeholder*="Cari" i], input[aria-label*="Filter" i]'
    )
    if filter_input.count() > 0 and filter_input.first.is_visible():
        log("Menguji kontrol filter teks tabel...")
        filter_input.first.click()
        filter_input.first.type("Jawa", delay=50)
        time.sleep(0.8)
        filter_input.first.fill("")
        time.sleep(0.5)

    dim_selects = result_panel.locator("select")
    if dim_selects.count() > 0 and dim_selects.first.is_visible():
        options = dim_selects.first.locator("option")
        if options.count() > 1:
            log("Menguji kontrol pemilih dimensi/filter dropdown...")
            second_val = options.nth(1).get_attribute("value")
            if second_val is not None:
                dim_selects.first.select_option(second_val)
                time.sleep(0.8)

    transpose_btn = result_panel.get_by_role(
        "button", name=re.compile(r"Putar Tabel|Transpos|Tukar Sumbu", re.I)
    )
    if transpose_btn.count() > 0 and transpose_btn.first.is_visible():
        log("Menguji tombol transpos tabel...")
        transpose_btn.first.click()
        time.sleep(1.0)
        transpose_btn.first.click()
        time.sleep(0.7)

    # Open Grafik Tren tab and Unduh menu
    if safe_click_tab(page, r"Grafik Tren"):
        time.sleep(1.0)

    unduh_btn = result_panel.get_by_role("button", name=re.compile(r"^Unduh", re.I)).first
    if unduh_btn.count() > 0 and unduh_btn.is_visible():
        log("Membuka menu Unduh...")
        unduh_btn.click()
        time.sleep(1.3)


def record_demo_pdf_publikasi(page: Page, poster_path: Path, timeout_ms: int) -> None:
    """Scenario 2: Publication/PDF query, Publikasi & BRS, Baca PDF, toggle Pratinjau PDF / Baca Teks."""
    submit_query(page, "Publikasi Statistik Indonesia terbaru", timeout_ms=15000)
    wait_for_agent_response(page, timeout_ms=timeout_ms)

    safe_click_tab(page, r"Publikasi & BRS")
    time.sleep(0.9)

    baca_pdf_btn = page.get_by_role("button", name=re.compile(r"Baca PDF", re.I)).first
    try:
        baca_pdf_btn.wait_for(state="visible", timeout=15000)
        log("Membuka dialog Baca PDF...")
        baca_pdf_btn.click()
    except PlaywrightTimeoutError:
        log("Tombol Baca PDF tidak tersedia pada hasil saat ini.")
        page.screenshot(path=str(poster_path))
        return

    dialog = page.locator('[role="dialog"]').first
    dialog.wait_for(state="visible", timeout=10000)

    # Wait for PDF iframe preview spinner to finish if possible
    pdf_spinner = dialog.get_by_text(re.compile(r"Memuat pratinjau PDF", re.I))
    try:
        if pdf_spinner.count() > 0 and pdf_spinner.first.is_visible():
            pdf_spinner.first.wait_for(state="hidden", timeout=15000)
    except PlaywrightTimeoutError:
        log("Pratinjau PDF masih memuat, melanjutkan ke Baca Teks.")
    time.sleep(1.2)

    baca_teks_btn = dialog.get_by_role("button", name=re.compile(r"Baca Teks", re.I)).first
    if baca_teks_btn.is_visible():
        log("Beralih ke mode Baca Teks...")
        baca_teks_btn.click()
        extract_spinner = dialog.get_by_text(re.compile(r"Mengekstrak teks dokumen PDF", re.I))
        try:
            if extract_spinner.count() > 0:
                extract_spinner.first.wait_for(state="hidden", timeout=25000)
        except PlaywrightTimeoutError:
            log("Ekstraksi teks PDF masih berlangsung, melanjutkan...")
        time.sleep(1.5)

    # Capture poster screenshot with loaded PDF / extracted text view
    page.screenshot(path=str(poster_path))
    log(f"Poster disimpan: {poster_path.name}")

    pratinjau_btn = dialog.get_by_role("button", name=re.compile(r"Pratinjau PDF", re.I)).first
    if pratinjau_btn.is_visible():
        log("Kembali ke mode Pratinjau PDF...")
        pratinjau_btn.click()
        time.sleep(1.4)


def record_demo_slash_infografis(page: Page, poster_path: Path, timeout_ms: int) -> None:
    """Scenario 3: Type / to trigger slash-skill popup, pick /infographic, run query, preview infographic & citations."""
    hero_input = page.locator('input[aria-label="Cari data statistik BPS"]')
    chat_textarea = page.locator('textarea[aria-label="Ketik pertanyaan statistik BPS"]')

    target_input = hero_input.first if hero_input.count() > 0 and hero_input.first.is_visible() else chat_textarea.first
    target_input.wait_for(state="visible", timeout=15000)
    target_input.click()
    target_input.fill("")
    log("Mengetik '/' untuk memunculkan daftar perintah cepat...")
    target_input.type("/", delay=80)
    time.sleep(0.8)

    slash_option = page.locator(
        '[role="option"]:has-text("/infographic"), [role="menuitem"]:has-text("/infographic"), button:has-text("/infographic")'
    ).first

    picked_from_popup = False
    try:
        slash_option.wait_for(state="visible", timeout=2500)
        log("Memilih /infographic dari popup autocomplete...")
        time.sleep(0.7)
        slash_option.click()
        picked_from_popup = True
        time.sleep(0.5)
    except PlaywrightTimeoutError:
        log("Popup autocomplete '/' belum muncul di input ini, mengetik perintah lengkap secara manual.")
        target_input.type("infographic ", delay=40)

    topic_suffix = "kemiskinan Indonesia terbaru"
    current_val = target_input.input_value()
    if topic_suffix not in current_val:
        if current_val and not current_val.endswith(" "):
            target_input.type(" ", delay=30)
        target_input.type(topic_suffix, delay=30)
    time.sleep(0.4)

    if picked_from_popup or hero_input.count() > 0 and hero_input.first.is_visible():
        submit_btn = page.get_by_role("button", name=re.compile(r"Cari Data", re.I))
        if submit_btn.count() > 0 and submit_btn.first.is_visible():
            submit_btn.first.click()
        else:
            page.locator('button[aria-label="Kirim pertanyaan"]').first.click()
    else:
        page.locator('button[aria-label="Kirim pertanyaan"]').first.click()

    wait_for_agent_response(page, timeout_ms=timeout_ms)

    safe_click_tab(page, r"Publikasi & BRS")
    time.sleep(1.0)

    lihat_gambar_btn = page.get_by_role("button", name=re.compile(r"Lihat Gambar", re.I)).first
    if lihat_gambar_btn.count() > 0 and lihat_gambar_btn.is_visible():
        log("Membuka pratinjau infografis (Lihat Gambar)...")
        lihat_gambar_btn.click()
        time.sleep(1.5)
        page.screenshot(path=str(poster_path))
        log(f"Poster disimpan: {poster_path.name}")
        page.keyboard.press("Escape")
        time.sleep(0.6)
    else:
        page.screenshot(path=str(poster_path))
        log(f"Poster disimpan: {poster_path.name}")

    # Also show Sumber & Sitasi briefly
    if safe_click_tab(page, r"Sumber & Sitasi"):
        time.sleep(1.2)


SCENARIOS: dict[str, Callable[[Page, Path, int], None]] = {
    "demo-tabel-dinamis": record_demo_tabel_dinamis,
    "demo-pdf-publikasi": record_demo_pdf_publikasi,
    "demo-slash-infografis": record_demo_slash_infografis,
}


def run_scenario(
    browser: Browser,
    name: str,
    runner: Callable[[Page, Path, int], None],
    base_url: str,
    timeout_ms: int,
) -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    poster_path = OUTPUT_DIR / f"{name}.png"
    video_dest = OUTPUT_DIR / f"{name}.webm"

    log(f"=== Memulai perekaman skenario: {name} ===")
    with tempfile.TemporaryDirectory(prefix=f"allstats-{name}-") as tmp_dir:
        context = browser.new_context(
            viewport=VIEWPORT,
            record_video_dir=tmp_dir,
            record_video_size=VIEWPORT,
            locale="id-ID",
        )
        context.add_init_script("localStorage.removeItem('allstats-chat-history-v1');")
        page = context.new_page()
        page.set_default_timeout(timeout_ms)

        try:
            page.goto(base_url, wait_until="domcontentloaded", timeout=30000)
            time.sleep(0.9)
            runner(page, poster_path, timeout_ms)
            time.sleep(0.6)
        finally:
            video = page.video
            context.close()
            if video is not None:
                raw_video_path = Path(video.path())
                if raw_video_path.exists():
                    shutil.move(str(raw_video_path), str(video_dest))
                    size_kb = video_dest.stat().st_size / 1024
                    log(f"Video tersimpan: {video_dest} ({size_kb:.1f} KB)")
                else:
                    log(f"Peringatan: berkas video sementara tidak ditemukan untuk {name}.")

    log(f"=== Selesai skenario: {name} ===")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Rekam video panduan interaktif Allstats Desk ke public/demos/."
    )
    parser.add_argument(
        "--base-url",
        default=DEFAULT_BASE_URL,
        help=f"URL aplikasi yang berjalan (default: {DEFAULT_BASE_URL})",
    )
    parser.add_argument(
        "--scenario",
        choices=["all", *SCENARIOS.keys()],
        default="all",
        help="Skenario yang ingin direkam (default: all)",
    )
    parser.add_argument(
        "--timeout-ms",
        type=int,
        default=90000,
        help="Batas waktu tunggu respons API/UI dalam milidetik (default: 90000)",
    )
    parser.add_argument(
        "--headed",
        action="store_true",
        help="Jalankan Chromium dengan jendela terlihat (non-headless)",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    targets = (
        list(SCENARIOS.items())
        if args.scenario == "all"
        else [(args.scenario, SCENARIOS[args.scenario])]
    )

    log(f"Target URL: {args.base_url} | Output: {OUTPUT_DIR}")
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=not args.headed)
        try:
            for name, runner in targets:
                try:
                    run_scenario(browser, name, runner, args.base_url, args.timeout_ms)
                except Exception as exc:
                    log(f"GALAT pada skenario {name}: {exc}")
                    return 1
        finally:
            browser.close()

    log("Semua skenario berhasil direkam.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
