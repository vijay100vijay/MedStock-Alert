#!/usr/bin/env python3
"""Record an actual MedStock Alert walkthrough in Chromium and assemble a narrated MP4."""
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "dist"
TMP = Path(tempfile.mkdtemp(prefix="medstock-real-tour-"))
FONT_REG = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
FONT_BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
WIDTH, HEIGHT = 1280, 720
FPS = 24
SCENE_SECONDS = 15

CHAPTERS = [
    ("Dashboard overview", "See products, live batches, expiry risk and urgent actions in one daily view.",
     "Start from the dashboard. It summarises products, batches with positive stock, expiry risk, low stock and the work that needs attention today."),
    ("Batch-wise inventory", "Identify each medicine, manufacturer, formulation and lot.",
     "Live Inventory is batch-wise. Search by medicine or batch, confirm the manufacturer and formulation, and check the available quantity before issuing stock."),
    ("Stock history", "Keep a record of every receipt, issue, return and adjustment.",
     "Every stock movement records the quantity before and after the transaction, the batch, the reason and the operator identity. Review this ledger when reconciling stock."),
    ("Expiry alerts", "Review expired stock and urgent batches due within seven days.",
     "The expiry watchlist shows all active batches with stock, even when no scheduled reminder is due today. Expired stock must be quarantined and cannot be issued."),
    ("Discarded history", "Trace each write-off by batch, quantity and reason.",
     "Record damaged or expired stock with a documented reason. Batch records are archived instead of deleted, so previous movements and disposal history remain linked."),
    ("Reports and analytics", "Review stock levels, transactions and disposal records.",
     "Use reports to review inventory and stock movements. Export your data regularly. CSV is available offline; Excel requires the spreadsheet library."),
    ("Device reminders and backups", "Enable Android notifications and export a recoverable backup.",
     "Enable device notifications in Settings. Android reminders are scheduled locally. Save regular JSON backups and export batch-level CSV files to a safe location."),
    ("Secure sign-in and organisation setup", "Verify new sign-ins with an authenticator and protect this device with a nine-digit PIN.",
     "Sign in with Google or with the verified email and password for the same MedStock account. If that account has a linked Google identity, complete the six-digit authenticator check when signing in on a new device. MedStock does not send new-device approval emails or SMS. On first use, create your nine-digit app PIN. Ordinary app openings use this local PIN while the saved account session remains valid. Enter your organisation name, your name, contact number and organisation type, then invite authorised team members and assign their roles.")
]

def run(command):
    result = subprocess.run(command, text=True, capture_output=True)
    if result.returncode:
        detail = (result.stderr or result.stdout or "Unknown command failure").strip()
        raise RuntimeError("Command failed: " + " ".join(map(str, command)) + "\n" + detail[-5000:])

def reserve_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]

def wait_for_server(url, process):
    for _ in range(100):
        if process.poll() is not None:
            raise RuntimeError("Local preview server exited before the tour could be recorded.")
        try:
            with urllib.request.urlopen(url, timeout=2) as response:
                if response.status == 200:
                    return
        except Exception:
            time.sleep(0.25)
    raise RuntimeError("Local MedStock preview server did not start.")


def verify_fixed_navigation(page, expected_top, label):
    page.evaluate("window.scrollTo(0, 0)")
    page.wait_for_timeout(120)
    initial = page.locator(".sidebar").bounding_box()
    if not initial:
        raise RuntimeError(f"{label}: navigation sidebar is missing.")
    page.evaluate("window.scrollTo(0, Math.min(900, Math.max(0, document.documentElement.scrollHeight - window.innerHeight)))")
    page.wait_for_timeout(220)
    after = page.locator(".sidebar").bounding_box()
    position = page.locator(".sidebar").evaluate("(node) => getComputedStyle(node).position")
    if not after or abs(after["y"] - expected_top) > 2 or position != "fixed":
        raise RuntimeError(f"{label}: sidebar did not stay pinned while scrolling (top={after['y'] if after else 'missing'}, expected={expected_top}, position={position}).")
    page.evaluate("window.scrollTo(0, 0)")
    page.wait_for_timeout(100)

def overlay_chapter(image_path, chapter_number, title, subtitle):
    image = Image.open(image_path).convert("RGB").resize((WIDTH, HEIGHT), Image.Resampling.LANCZOS)
    draw = ImageDraw.Draw(image, "RGBA")
    draw.rectangle((0, HEIGHT-105, WIDTH, HEIGHT), fill=(8, 28, 42, 235))
    draw.rounded_rectangle((36, HEIGHT-77, 88, HEIGHT-31), radius=12, fill=(20, 151, 140, 255))
    draw.text((62, HEIGHT-54), f"{chapter_number:02d}", font=ImageFont.truetype(FONT_BOLD, 19), fill=(255,255,255), anchor="mm")
    draw.text((108, HEIGHT-78), title, font=ImageFont.truetype(FONT_BOLD, 23), fill=(255,255,255))
    draw.text((108, HEIGHT-47), subtitle, font=ImageFont.truetype(FONT_REG, 13), fill=(205,225,233))
    draw.text((WIDTH-34, HEIGHT-51), "MEDSTOCK ALERT · PROFESSIONAL INVENTORY", font=ImageFont.truetype(FONT_BOLD, 10), fill=(149,196,202), anchor="ra")
    image.save(image_path, optimize=True)

def main():
    OUT.mkdir(parents=True, exist_ok=True)
    port = reserve_port()
    server = subprocess.Popen(
        [sys.executable, "-m", "http.server", str(port), "--bind", "127.0.0.1"],
        cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
    )
    clips = []
    page_errors = []
    try:
        server_health_url = f"http://127.0.0.1:{port}/index.html"
        url = f"http://medstock-preview.invalid:{port}/index.html"
        wait_for_server(server_health_url, server)
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(headless=True, args=["--no-sandbox", "--disable-dev-shm-usage", "--host-resolver-rules=MAP medstock-preview.invalid 127.0.0.1"])
            context = browser.new_context(viewport={"width": 1365, "height": 768}, device_scale_factor=1, service_workers="block")
            page = context.new_page()
            page.on("pageerror", lambda error: page_errors.append(str(error)))
            # The real app must require policy acceptance. The tour runs in an isolated automated browser,
            # so it pre-acknowledges the exact policy version only to let the capture reach app screens.
            app_html = (ROOT / "index.html").read_text(encoding="utf-8")
            privacy_match = re.search(r"MEDSTOCK_PRIVACY_POLICY_VERSION='([^']+)'", app_html)
            if not privacy_match:
                raise RuntimeError("The app privacy policy version could not be read for the isolated tour preview.")
            page.add_init_script(f"localStorage.setItem('medstock-privacy-accepted-version', '{privacy_match.group(1)}');")
            page.add_init_script("localStorage.setItem('medstock-auth-public-config-v1', JSON.stringify({url:'https://xvsagsfuejuzfkkysdgv.supabase.co',anonKey:'sb_publishable_tour_preview'}));")
            page.goto(url, wait_until="domcontentloaded", timeout=60000)
            page.locator(".main").wait_for(state="visible", timeout=30000)
            page.locator(".main h1").wait_for(state="visible", timeout=30000)
            page.wait_for_timeout(1200)

            # Seed only from the Settings demo-data tool, then reload to the dashboard.
            settings_nav = page.locator('.nav-btn[data-page="settings"]').first
            if settings_nav.count() == 0:
                raise RuntimeError("Settings navigation is missing; cannot prepare safe demo data.")
            settings_nav.click()
            page.wait_for_timeout(500)
            seed = page.locator('[data-action="seed"]').first
            if seed.count() == 0:
                # A protected signed-out dashboard exposes only an explicit,
                # clearly labelled demo-data action and never real stock.
                dashboard_nav = page.locator('.nav-btn[data-page="dashboard"]').first
                if dashboard_nav.count() > 0:
                    dashboard_nav.click()
                seed = page.locator('[data-action="seed"]').first
            if seed.count() == 0:
                raise RuntimeError("The safe demo-data action is missing from Dashboard and Settings.")
            seed.click()
            page.wait_for_timeout(700)
            page.goto(url, wait_until="domcontentloaded", timeout=60000)
            page.locator(".main h1").wait_for(state="visible", timeout=30000)
            page.wait_for_timeout(450)

            # Verify the desktop sidebar and mobile horizontal navigation remain visible during long dashboard scrolls.
            verify_fixed_navigation(page, 60, 'Desktop dashboard')
            page.set_viewport_size({"width": 390, "height": 844})
            verify_fixed_navigation(page, 56, 'Mobile dashboard')
            page.set_viewport_size({"width": 1365, "height": 768})
            page.evaluate("window.scrollTo(0, 0)")
            page.wait_for_timeout(120)

            selectors = [
                ("dashboard", None),
                ("inventory", "inventory"),
                ("movements", "movements"),
                ("alerts", "alerts"),
                ("discarded", "discarded"),
                ("reports", "reports"),
                ("settings", "settings"),
            ]
            screenshots = []
            for index, (name, nav_key) in enumerate(selectors, start=1):
                if nav_key:
                    button = page.locator(f'.nav-btn[data-page="{nav_key}"]').first
                    if button.count() == 0:
                        raise RuntimeError(f"Tour chapter navigation item is missing: {nav_key}")
                    button.click()
                    page.wait_for_timeout(450)
                page.evaluate("window.scrollTo(0,0)")
                page.wait_for_timeout(200)
                path = TMP / f"chapter_{index:02d}.png"
                page.screenshot(path=str(path), full_page=False, animations="disabled")
                screenshots.append(path)

            # Show the sign-in screen without attempting real authentication.
            auth_button = page.locator('#authSignInBtn').first
            if auth_button.count():
                auth_button.click()
                page.wait_for_timeout(350)
                path = TMP / "chapter_08.png"
                page.screenshot(path=str(path), full_page=False, animations="disabled")
                screenshots.append(path)
            else:
                screenshots.append(screenshots[-1])

            # Keep the final tour honest: every chapter image is a real screen from this app build.
            for index, (chapter, screen_path) in enumerate(zip(CHAPTERS, screenshots), start=1):
                overlay_chapter(screen_path, index, chapter[0], chapter[1])
                audio_path = TMP / f"voice_{index:02d}.mp3"
                clip_path = TMP / f"clip_{index:02d}.mp4"
                run([str(Path(sys.executable).with_name("edge-tts")), "--voice", "en-IN-NeerjaNeural", "--rate=-15%", "--text", chapter[2], "--write-media", str(audio_path)])
                run([
                    "ffmpeg", "-y", "-loglevel", "error", "-loop", "1", "-framerate", str(FPS), "-i", str(screen_path),
                    "-i", str(audio_path), "-t", str(SCENE_SECONDS),
                    "-vf", f"scale={WIDTH}:{HEIGHT}:flags=lanczos,zoompan=z='min(zoom+0.00018,1.06)':d={FPS*SCENE_SECONDS}:s={WIDTH}x{HEIGHT}:fps={FPS},format=yuv420p",
                    "-af", f"apad=pad_dur={SCENE_SECONDS},atrim=duration={SCENE_SECONDS}",
                    "-c:v", "libx264", "-preset", "medium", "-crf", "24", "-threads", "2",
                    "-c:a", "aac", "-b:a", "80k", "-ac", "1", "-ar", "22050",
                    "-t", str(SCENE_SECONDS), "-movflags", "+faststart", str(clip_path)
                ])
                clips.append(clip_path)
            browser.close()
        if page_errors:
            raise RuntimeError("Application JavaScript errors during real-app video capture:\n" + "\n".join(page_errors[:10]))

        # The first chapter is an actual MedStock screen and becomes the video poster.
        shutil.copy2(screenshots[0], OUT / "medstock-app-tour-poster.png")
        concat_file = TMP / "concat.txt"
        concat_file.write_text("".join("file '" + str(clip) + "'\n" for clip in clips), encoding="utf-8")
        destination = OUT / "medstock-app-tour.mp4"
        run(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", str(concat_file),
             "-vf", f"fps={FPS},format=yuv420p", "-c:v", "libx264", "-preset", "medium", "-crf", "24",
             "-c:a", "aac", "-b:a", "80k", "-ac", "1", "-ar", "22050", "-movflags", "+faststart", str(destination)])

        for folder in (ROOT, ROOT / "www", ROOT / "public"):
            asset_dir = Path(folder) / "media"
            asset_dir.mkdir(parents=True, exist_ok=True)
            shutil.copy2(destination, asset_dir / "medstock-app-tour.mp4")
            shutil.copy2(OUT / "medstock-app-tour-poster.png", asset_dir / "medstock-app-tour-poster.png")
        print(f"Recorded actual MedStock screens and created narrated 720p tour ({destination.stat().st_size:,} bytes).")
    finally:
        server.terminate()
        try:
            server.wait(timeout=5)
        except subprocess.TimeoutExpired:
            server.kill()

if __name__ == "__main__":
    main()
