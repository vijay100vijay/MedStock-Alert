#!/usr/bin/env python3
"""Generate the MedStock Alert narrated app-tour MP4 for the release asset."""
import os
import shutil
import subprocess
import tempfile
from PIL import Image, ImageDraw, ImageFont

W, H = 960, 540
OUT = os.path.abspath("dist")
TMP = tempfile.mkdtemp(prefix="medstock-tour-")
FONT_REG = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
FONT_BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
FONT_MED = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"

def font(size, bold=False):
    return ImageFont.truetype(FONT_BOLD if bold else FONT_MED, size)

def rr(draw, box, radius, fill, outline=None, width=1):
    draw.rounded_rectangle(box, radius=radius, fill=fill, outline=outline, width=width)

SCENES = [
    ("GET THE BIG PICTURE", "Know your stock.",
     "A clear dashboard brings products, active batches, low stock and expiry risk into one place.",
     [("Dashboard overview", "A daily snapshot of your store"), ("128 products", "246 batches tracked"),
      ("12 expiring soon", "3 expired batches")],
     "Welcome to MedStock Alert. Your pharmacy inventory, batch records and expiry risks are organised in one clear workspace."),
    ("BATCH-WISE INVENTORY", "Every batch matters.",
     "Keep each product batch separate with its own quantity, expiry date, supplier and location.",
     [("Live inventory", "Search, filter and manage batches"), ("Paracetamol 500 mg", "Batch PCM-2601 · 120 strips"),
      ("Amoxicillin 500 mg", "Batch AMX-2512 · 240 strips"), ("Surgical gloves", "Batch GLV-2603 · 80 boxes"),
      ("BP monitor", "Batch BP-014 · 6 units")],
     "In Live Inventory, every batch has its own balance. Search by product, batch, manufacturer or supplier, and use Manage to record a transaction."),
    ("CONTROL EVERY MOVEMENT", "A traceable stock ledger.",
     "Record receipts, dispatches, returns, transfers, adjustments and disposals without losing the history.",
     [("Stock history", "A dated transaction ledger"), ("Received", "Plus 60 strips · Balance 180"),
      ("Dispatched", "Minus 20 strips · Balance 160"), ("Returned", "Plus 5 strips · Balance 165"),
      ("Discarded", "Minus 2 strips · Balance 163")],
     "Use the Manage action to receive, dispatch, return, transfer, adjust or discard stock. Each movement records the quantity before and after the transaction."),
    ("STAY AHEAD OF EXPIRY", "Reminders by batch.",
     "Choose standard or custom reminder days and identify stock that needs action before it expires.",
     [("Expiry watchlist", "Sort by nearest expiry"), ("Critical · 1 day left", "Paracetamol 500 mg"),
      ("Warning · 7 days left", "Amoxicillin 500 mg"), ("Upcoming · 30 days left", "Surgical gloves"),
      ("Reviewed", "Alert history stays available")],
     "Set expiry reminder preferences for each batch, including custom day offsets. The app highlights critical, upcoming and expired stock for review."),
    ("DEVICE NOTIFICATIONS", "Alerts beyond the screen.",
     "On Android, schedule expiry reminders on the phone and allow notifications to appear on the lock screen.",
     [("Device notifications", "Permission status: enabled"), ("Today at 9 AM", "Expiry-day reminder"),
      ("7 days before", "Selected batch reminder"), ("Expired stock", "Action required")],
     "On Android, enable Device Notifications in Settings. MedStock schedules local reminders on the phone. Battery saving settings can delay notifications."),
    ("REPORTS AND RECORDS", "Know what changed.",
     "Review inventory value, stock movement, discarded history and daily activity. Export records for backup and analysis.",
     [("Reports and analytics", "Export and review your records"), ("Stock by unit", "Strips · boxes · pieces"),
      ("Movement history", "Receipts and dispatches"), ("Discarded history", "Reason and responsible user"),
      ("Backup", "JSON and Excel export")],
     "Use Reports for inventory summaries and exports. Download regular JSON backups and keep stock movement and disposal history for audit and review."),
    ("GOOGLE-ONLY CLOUD ACCESS", "One secure sign-in.",
     "Use Google authentication to access your organisation workspace and synchronise authorised inventory across devices.",
     [("Cloud workspace", "Google account connected"), ("Organisation owner", "Manage workspace members"),
      ("Inventory manager", "Update stock and batches"), ("Staff", "Read-only access"),
      ("Sync protection", "Resolve conflicts before replacing data")],
     "MedStock now supports Google-only access. Organisation roles control who can view, manage or update shared inventory. Database policies verify organisation membership."),
    ("READY FOR YOUR WORKDAY", "One workspace for better control.",
     "Track stock, manage expiry risk, review notifications and protect your records with routine backups.",
     [("MedStock Alert", "Inventory control made clear"), ("Add stock", "Start with a product and batch"),
      ("Enable reminders", "Choose the dates that matter"), ("Sync securely", "Use your Google account")],
     "That is the MedStock Alert walkthrough. Start by adding your real products and batches, enable the reminders you need, and use Google sign-in for your shared cloud workspace.")
]

def draw_scene(index, kicker, title, subtitle, rows):
    image = Image.new("RGB", (W, H), (9, 26, 40))
    d = ImageDraw.Draw(image)
    d.ellipse((650, -180, 1120, 290), fill=(16, 62, 79))
    d.ellipse((770, 240, 1180, 650), fill=(13, 47, 65))
    rr(d, (55, 38, 103, 86), 13, (17, 152, 143))
    d.text((79, 60), "M", font=font(27, True), fill="white", anchor="mm")
    d.text((120, 44), "MEDSTOCK ALERT", font=font(15, True), fill=(180, 225, 220))
    d.text((120, 66), "PHARMACY INVENTORY CONTROL", font=font(9, True), fill=(140, 174, 190))
    d.text((900, 56), f"{index:02d} / 08", font=font(13, True), fill=(160, 190, 205), anchor="ra")
    d.text((58, 145), kicker.upper(), font=font(13, True), fill=(68, 210, 194))
    d.text((58, 180), title, font=font(34, True), fill=(248, 252, 255))
    words, lines, line = subtitle.split(), [], ""
    for word in words:
        candidate = (line + " " + word).strip()
        if d.textlength(candidate, font=font(15)) > 405 and line:
            lines.append(line)
            line = word
        else:
            line = candidate
    if line:
        lines.append(line)
    for j, text in enumerate(lines):
        d.text((60, 238 + j * 25), text, font=font(15), fill=(183, 203, 214))
    for j, text in enumerate([
        "Batch-wise quantities and locations",
        "Expiry alerts and transaction history",
        "Backups and secure cloud access"
    ]):
        y = 345 + j * 34
        rr(d, (60, y, 78, y + 18), 6, (23, 105, 105))
        d.text((69, y + 9), "✓", font=font(12, True), fill=(221, 255, 249), anchor="mm")
        d.text((91, y + 1), text, font=font(13, True), fill=(219, 232, 240))

    rr(d, (510, 128, 910, 460), 22, (244, 248, 250))
    rr(d, (510, 128, 910, 177), 22, (18, 51, 70))
    d.rectangle((510, 153, 910, 177), fill=(18, 51, 70))
    rr(d, (527, 140, 550, 163), 7, (20, 163, 151))
    d.text((538, 151), "M", font=font(13, True), fill="white", anchor="mm")
    d.text((562, 143), "MedStock Alert", font=font(12, True), fill=(242, 248, 251))
    d.text((891, 151), "● ● ●", font=font(10, True), fill=(125, 163, 175), anchor="ra")
    d.text((535, 195), rows[0][0], font=font(17, True), fill=(25, 57, 75))
    d.text((535, 221), rows[0][1], font=font(10), fill=(107, 129, 143))
    if index == 1:
        values = [("PRODUCTS", "128"), ("ACTIVE BATCHES", "246"), ("EXPIRING", "12"), ("EXPIRED", "3")]
        for j, (label, value) in enumerate(values):
            x, y = 535 + (j % 2) * 177, 252 + (j // 2) * 83
            rr(d, (x, y, x + 164, y + 68), 10, (255, 255, 255), outline=(228, 235, 239))
            d.text((x + 12, y + 10), label, font=font(8, True), fill=(115, 137, 149))
            d.text((x + 12, y + 32), value, font=font(21, True), fill=(23, 59, 78))
    else:
        y = 252
        colors = [(19, 139, 131), (214, 159, 61), (193, 81, 73), (69, 127, 173)]
        for j, row in enumerate(rows[1:5]):
            rr(d, (535, y, 885, y + 41), 9, (255, 255, 255), outline=(226, 234, 239))
            rr(d, (547, y + 11, 558, y + 27), 4, colors[j % 4])
            d.text((570, y + 8), row[0], font=font(10, True), fill=(38, 66, 84))
            d.text((570, y + 23), row[1], font=font(8), fill=(117, 137, 151))
            y += 48
    d.text((60, 510), "BATCH-WISE CONTROL  •  EXPIRY TRACKING  •  SECURE CLOUD WORKSPACE",
           font=font(9, True), fill=(119, 158, 174))
    d.text((900, 510), "MEDSTOCK", font=font(9, True), fill=(119, 158, 174), anchor="ra")
    return image

def run(command):
    completed = subprocess.run(command, text=True, capture_output=True)
    if completed.returncode:
        detail = (completed.stderr or completed.stdout or "Unknown command failure").strip()
        raise RuntimeError("Command failed: " + " ".join(command) + "\n" + detail[-5000:])

def main():
    os.makedirs(OUT, exist_ok=True)
    clips = []
    for index, scene in enumerate(SCENES, 1):
        kicker, title, subtitle, rows, narration = scene
        image = draw_scene(index, kicker, title, subtitle, rows)
        image_path = os.path.join(TMP, f"scene_{index:02d}.png")
        if index == 1:
            poster_path = os.path.join(OUT, 'medstock-app-tour-poster.png')
            image.resize((1280, 720), Image.Resampling.LANCZOS).save(poster_path, optimize=True)
        audio_path = os.path.join(TMP, f"audio_{index:02d}.wav")
        clip_path = os.path.join(TMP, f"clip_{index:02d}.mp4")
        image.resize((1280, 720), Image.Resampling.LANCZOS).save(image_path, optimize=True)
        run(["espeak", "-v", "en-us+f3", "-s", "148", "-p", "48", "-a", "170", "-w", audio_path, narration])
        duration = float(subprocess.check_output([
            "ffprobe", "-v", "error", "-show_entries", "format=duration",
            "-of", "default=noprint_wrappers=1:nokey=1", audio_path
        ]).decode().strip())
        run([
            "ffmpeg", "-y", "-loglevel", "error", "-loop", "1", "-framerate", "24", "-i", image_path,
            "-i", audio_path, "-t", str(duration), "-vf", "scale=1280:720:flags=lanczos,fps=24,format=yuv420p",
            "-c:v", "libx264", "-preset", "medium", "-crf", "25", "-threads", "2",
            "-c:a", "aac", "-b:a", "64k", "-ac", "1", "-shortest", "-movflags", "+faststart", clip_path
        ])
        clips.append(clip_path)
    concat_file = os.path.join(TMP, "concat.txt")
    with open(concat_file, "w", encoding="utf-8") as handle:
        for clip in clips:
            handle.write("file '" + clip + "'\n")
    destination = os.path.join(OUT, "medstock-app-tour.mp4")
    run(["ffmpeg", "-y", "-loglevel", "error", "-fflags", "+genpts", "-f", "concat", "-safe", "0", "-i", concat_file,
         "-vf", "fps=24,format=yuv420p", "-c:v", "libx264", "-preset", "medium", "-crf", "25",
         "-c:a", "aac", "-b:a", "64k", "-ac", "1", "-ar", "22050", "-movflags", "+faststart", destination])
    for folder in ('.', 'www', 'public'):
        asset_dir = os.path.join(os.path.abspath(folder), 'media')
        os.makedirs(asset_dir, exist_ok=True)
        shutil.copy2(destination, os.path.join(asset_dir, 'medstock-app-tour.mp4'))
        shutil.copy2(poster_path, os.path.join(asset_dir, 'medstock-app-tour-poster.png'))
        print(f"Bundled the narrated app tour into {asset_dir}.")
    print(f"Created {destination} ({os.path.getsize(destination)} bytes).")

if __name__ == "__main__":
    main()
