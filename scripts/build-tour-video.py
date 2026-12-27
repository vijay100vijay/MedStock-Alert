#!/usr/bin/env python3
"""Build an offline, portrait MedStock Alert walkthrough from real app screens and sample-only data."""
import json, os, shutil, socket, subprocess, sys, tempfile, time, urllib.request, wave
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/"media"
TMP=Path(tempfile.mkdtemp(prefix="medstock-watch-tour-"))
PREVIEW=TMP/"preview"
WIDTH,HEIGHT=720,1600
SCREEN_HEIGHT=1440
VIEWPORT_WIDTH,VIEWPORT_HEIGHT=432,864
FPS=24
SPEECH_RATE=116
SENTENCE_PAUSE=0.32
CHAPTER_PAUSE=1.25
FONT_REG="/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
FONT_BOLD="/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"

CHAPTERS=[
 {"title":"Sign-in and secure access","setup":"signin","shots":[
  ("#modal [data-action='auth-google']","Sign in to MedStock Alert with your approved Google account to access your organisation's shared inventory."),
  ("#authForm [name='email']","The sign-in screen also supports a verified email address and password, depending on your organisation's setup."),
  ("#modal [data-action='auth-google']","When prompted, complete authenticator verification before opening your organisation workspace.")
 ]},
 {"title":"Dashboard overview","setup":"dashboard","shots":[
  ("#main .metrics .metric:first-child","The Dashboard gives you a quick view of products, stock batches, low stock and expiry risk."),
  ("#main .metrics .metric:nth-child(3)","Use the summary cards to find areas that need attention, then open the matching section."),
  ("#main [data-action='add-stock']","The Add stock shortcut lets an authorised user register a new medicine or batch.")
 ]},
 {"title":"Add stock and batch details","setup":"add-stock","shots":[
  ("#addStockForm [name='name']","Choose Add product or batch to record a new medicine, consumable or equipment item."),
  ("#addStockForm [name='manufacturer']","Enter the product name, manufacturer, strength or dosage form, and the batch number."),
  ("#addStockForm [name='expiryDate']","Record the exact expiry date printed on the pack, or use the month and year option."),
  ("#addStockForm [name='quantity']","Enter the quantity and the correct unit, then check the warehouse and minimum stock level."),
  ("#addStockForm .reminder-options","Choose the expiry reminder stages for this batch before saving the record.")
 ]},
 {"title":"Live batch inventory","setup":"inventory","shots":[
  ("#inventorySearch","Live Inventory keeps every lot separate, so its quantity, expiry date and warehouse remain traceable."),
  ("#inventoryFilter","Search by product, batch, manufacturer or supplier, and filter records that need attention."),
  ("#main [data-action='stock-action']","Open Manage on a batch to review its balance and record an authorised stock movement.")
 ]},
 {"title":"Dispatch and stock returns","setup":"dispatch","shots":[
  ("#stockActionForm [name='type']","Open Manage on the selected batch and review its current available balance before recording a movement."),
  ("#stockActionForm [name='quantity']","Choose Dispatch or Issue, enter the quantity and reference, and review the balance after the transaction."),
  ("#stockActionForm [name='type']","For a customer return, choose Stock returned; the app limits it to the outstanding dispatched quantity."),
  ("#stockActionForm [name='quantity']","Expired stock and stock expiring today cannot be dispatched or issued.")
 ]},
 {"title":"Stock history ledger","setup":"movements","shots":[
  ("#main .panel .tabs","Stock History records receipts, dispatches, returns, adjustments and transfers in a dated ledger."),
  ("#main .table-wrap","Check the before and after balances, reason, reference and operator when reconciling a batch.")
 ]},
 {"title":"Discarded history and audit trail","setup":"discarded","shots":[
  ("#discardSearch","Discarded History preserves written-off stock with its batch, quantity, reason and recorded date."),
  ("#discardReasonFilter","Search by product or reason, and export the record when an audit trail is required.")
 ]},
 {"title":"Expiry alerts and watchlist","setup":"alerts","shots":[
  ("#expiryWindowFilter","Expiry Alerts lists active batches that still have stock and an expiry date."),
  ("#expirySort","Filter by urgency and sort by the nearest date to prioritise review."),
  ("#main .note.warning-note","Never issue expired medicine; quarantine or dispose of it through your approved process.")
 ]},
 {"title":"Notification centre","setup":"notifications","shots":[
  ("#notificationFilter","Notification Centre keeps in-app alert messages so staff can review them later."),
  ("#main .notification-card","Filter unread and read messages, open a full alert, and inspect the linked batch."),
  ("#main .note.warning-note","Android device reminders require notification permission and reminder settings to be enabled.")
 ]},
 {"title":"Equipment care","setup":"equipment","shots":[
  ("#main .metrics .metric:first-child","Equipment Care tracks reusable instruments separately from medicine batches."),
  ("#main .panel .table-wrap","Review serial number, location, warranty, calibration and maintenance dates for each item.")
 ]},
 {"title":"Reports and analytics","setup":"reports","shots":[
  ("#main .metrics .metric:first-child","Reports summarise stock value, receipts, dispatches and disposal records from your inventory."),
  ("#main [data-action='backup']","Export reports regularly and compare quantities only when their units match.")
 ]},
 {"title":"Settings and app PIN","setup":"settings","shots":[
  ("#appFontSize","Settings controls organisation details, theme, font size, notification preferences and account access."),
  ("#appLockNewPin","The App Lock uses a nine digit PIN as an additional screen lock on this device."),
  ("#appLockConfirmPin","Enter the same nine digits again to confirm the PIN before saving it."),
  ("[data-action='save-app-lock']","Create the PIN only after signing in, and keep your device protected.")
 ]},
 {"title":"Backup and restore","setup":"backup","shots":[
  ("[data-action='backup']","Create a full JSON backup before changing devices or restoring important inventory records."),
  ("label[for='restoreFile']","Choose Restore from JSON backup, select a valid MedStock file, and review the confirmation before replacing local data."),
  ("label[for='restoreFile']","A valid backup contains the product and batch data needed to rebuild the local inventory.")
 ]},
 {"title":"Excel import and export","setup":"excel","shots":[
  ("[data-action='export-excel']","Export all data to Excel to save products, batches, stock history, discarded records and settings."),
  ("label[for='excelImportFile']","Choose an Excel file to import it, then select Merge or Replace carefully."),
  ("#excelImportMode","Merge adds compatible records while preserving existing entries; Replace replaces the current local data."),
  ("[data-action='export-excel']","Keep a separate JSON backup before importing or replacing important records.")
 ]}
]

def run(command):
 result=subprocess.run(command,text=True,capture_output=True)
 if result.returncode:
  detail=(result.stderr or result.stdout or "Unknown command failure").strip()
  raise RuntimeError("Command failed: "+" ".join(map(str,command))+"\n"+detail[-5000:])

def reserve_port():
 with socket.socket() as sock:
  sock.bind(("127.0.0.1",0))
  return sock.getsockname()[1]

def wait_for_server(url,process):
 for _ in range(100):
  if process.poll() is not None:
   raise RuntimeError("Local MedStock preview server exited before recording.")
  try:
   with urllib.request.urlopen(url,timeout=2) as response:
    if response.status==200:return
  except Exception:time.sleep(.25)
 raise RuntimeError("Local MedStock preview server did not start.")

def prepare_preview():
 PREVIEW.mkdir(parents=True,exist_ok=True)
 source=(ROOT/"index.html").read_text(encoding="utf-8")
 auth_guard=("if(!authSession?.user||!isGoogleAuthSession(authSession)){toast('Sign in before adding stock to your organisation.');authModal();return}"
            "if(!cloudOrgId){showFirstRunOrganisationSetup();return}"
            "if(!['owner','admin','pharmacist','inventory_manager'].includes(cloudOrgRole)){toast('Your organisation role does not allow stock changes. Ask an Owner or Admin for access.');return}")
 preview_guard=("if(!window.__MEDSTOCK_TOUR_CAPTURE__&&(!authSession?.user||!isGoogleAuthSession(authSession))){toast('Sign in before adding stock to your organisation.');authModal();return}"
                "if(!window.__MEDSTOCK_TOUR_CAPTURE__&&!cloudOrgId){showFirstRunOrganisationSetup();return}"
                "if(!window.__MEDSTOCK_TOUR_CAPTURE__&&!['owner','admin','pharmacist','inventory_manager'].includes(cloudOrgRole)){toast('Your organisation role does not allow stock changes. Ask an Owner or Admin for access.');return}")
 if source.count(auth_guard)!=1:
  raise RuntimeError("Could not identify exactly one Add Stock account and role guard for the isolated video preview.")
 source=source.replace(auth_guard,preview_guard,1)
 if "if(!window.__MEDSTOCK_TOUR_CAPTURE__&&!['owner','admin','pharmacist','inventory_manager'].includes(cloudOrgRole))" not in source:
  raise RuntimeError("The temporary tour preview did not gate the Add Stock role check correctly.")
 (PREVIEW/"index.html").write_text(source,encoding="utf-8")
 for item in ROOT.iterdir():
  if item.name in {".git","node_modules","android","index.html","media"}:continue
  target=PREVIEW/item.name
  if target.exists() or target.is_symlink():continue
  try:os.symlink(item,target,target_is_directory=item.is_dir())
  except OSError:
   if item.is_file():shutil.copy2(item,target)

def wait_for_main(page):
 page.locator(".main h1").wait_for(state="visible",timeout=30000)
 page.wait_for_timeout(300)

def close_modal_if_open(page):
 close=page.locator("#modal [data-close]").first
 if close.count() and close.is_visible():
  close.click(force=True)
  page.wait_for_timeout(180)

def go_to_page(page,name):
 close_modal_if_open(page)
 button=page.locator(".nav-btn[data-page='"+name+"']").first
 if button.count()==0:raise RuntimeError("App navigation item is missing: "+name)
 button.evaluate("(element)=>element.click()")
 page.wait_for_timeout(320)
 if not page.locator(".main h1").inner_text().strip():
  raise RuntimeError("The "+name+" page did not render.")

def create_sample_inventory(page):
 go_to_page(page,"settings")
 seed=page.locator("[data-action='seed']").first
 if seed.count()==0:raise RuntimeError("Settings sample-data action is missing.")
 seed.click(force=True)
 page.wait_for_timeout(500)
 sample_id=page.evaluate("""() => {
  const key='medstock-alert-v1';
  const data=JSON.parse(localStorage.getItem(key)||'{}');
  data.movements=Array.isArray(data.movements)?data.movements:[];
  data.alerts=Array.isArray(data.alerts)?data.alerts:[];
  data.equipment=Array.isArray(data.equipment)?data.equipment:[];
  const batch=data.batches.find(item=>item.batchNumber==='AMX-2512');
  if(!batch)throw new Error('Sample batch AMX-2512 was not created.');
  const before=Number(batch.currentQty||0),dispatched=Math.min(10,before);
  if(!data.movements.some(item=>item.id==='tour-sample-dispatch')){
   batch.currentQty=before-dispatched;
   data.movements.unshift({
    id:'tour-sample-dispatch',batchId:batch.id,productId:batch.productId,
    type:'dispatched',quantity:dispatched,before,after:batch.currentQty,
    reason:'Sample demonstration dispatch',date:new Date().toISOString(),
    performedBy:'Sample data',warehouse:batch.warehouse||'Sample store',
    isSample:true,sampleTag:'medstock-demo'
   });
  }
  if(!data.alerts.some(item=>item.id==='tour-sample-alert')){
   data.alerts.unshift({
    id:'tour-sample-alert',batchId:batch.id,title:'Sample expiry reminder',
    stage:'7d',status:'new',expiryDate:batch.expiryDate,
    message:'Sample reminder: review this batch before its expiry date.',
    createdAt:new Date().toISOString(),isSample:true,sampleTag:'medstock-demo'
   });
  }
  if(!data.equipment.some(item=>item.id==='tour-sample-equipment')){
   const date=days=>new Date(Date.now()+days*86400000).toISOString().slice(0,10);
   data.equipment.push({
    id:'tour-sample-equipment',name:'Cold-chain refrigerator monitor',
    model:'Temperature logger demo',manufacturer:'MedStock Sample Equipment',
    serialNumber:'DEMO-TEMP-001',location:'Sample vaccine store',
    calibrationDue:date(25),maintenanceDue:date(50),warrantyExpiry:date(180),
    isSample:true,sampleTag:'medstock-demo'
   });
  }
  localStorage.setItem(key,JSON.stringify(data));
  return batch.id;
 }""")
 page.reload(wait_until="domcontentloaded")
 wait_for_main(page)
 return sample_id

def prepare_chapter(page,setup,batch_id):
 close_modal_if_open(page)
 if setup=="signin":
  go_to_page(page,"dashboard")
  button=page.locator("#authSignInBtn").first
  if button.count()==0:button=page.locator("[data-action='auth-signin']").first
  button.click(force=True)
  page.locator("#authForm").wait_for(state="visible",timeout=10000)
  return
 if setup=="add-stock":
  go_to_page(page,"inventory")
  page.locator("#main [data-action='add-stock']").first.click(force=True)
  page.locator("#addStockForm").wait_for(state="visible",timeout=10000)
  return
 if setup=="dispatch":
  go_to_page(page,"inventory")
  manage=page.locator("[data-action='stock-action'][data-id='"+batch_id+"']").first
  if manage.count()==0:raise RuntimeError("Could not find the sample batch Manage action.")
  manage.click(force=True)
  page.locator("#stockActionForm").wait_for(state="visible",timeout=10000)
  page.locator("#stockActionForm select[name='type']").select_option("dispatched")
  page.wait_for_timeout(150)
  return
 pages={"dashboard":"dashboard","inventory":"inventory","movements":"movements","discarded":"discarded",
        "alerts":"alerts","notifications":"notifications","equipment":"equipment","reports":"reports",
        "settings":"settings","backup":"settings","excel":"settings"}
 if setup not in pages:raise RuntimeError("Unknown video chapter setup: "+setup)
 go_to_page(page,pages[setup])

def locate_target(page,selector):
 locator=page.locator(selector).first
 locator.wait_for(state="visible",timeout=12000)
 locator.scroll_into_view_if_needed(timeout=5000)
 page.wait_for_timeout(180)
 box=locator.bounding_box()
 if not box:raise RuntimeError("Could not measure highlighted app control: "+selector)
 return box

def wrap_text(draw,text,font,max_width):
 words=text.split();lines=[];current=""
 for word in words:
  candidate=word if not current else current+" "+word
  if draw.textbbox((0,0),candidate,font=font)[2]<=max_width:current=candidate
  else:
   if current:lines.append(current)
   current=word
 if current:lines.append(current)
 return lines

def make_portrait_frame(screenshot_path,box,chapter_number,chapter_title,caption,output_path):
 screen=Image.open(screenshot_path).convert("RGB").resize((WIDTH,SCREEN_HEIGHT),Image.Resampling.LANCZOS)
 draw=ImageDraw.Draw(screen,"RGBA")
 sx,sy=WIDTH/VIEWPORT_WIDTH,SCREEN_HEIGHT/VIEWPORT_HEIGHT
 left=max(5,int(box["x"]*sx)-9);top=max(5,int(box["y"]*sy)-9)
 right=min(WIDTH-5,int((box["x"]+box["width"])*sx)+9)
 bottom=min(SCREEN_HEIGHT-5,int((box["y"]+box["height"])*sy)+9)
 if right>left and bottom>top:
  draw.rounded_rectangle((left,top,right,bottom),radius=12,outline=(15,205,184,255),width=7)
  tag_font=ImageFont.truetype(FONT_BOLD,19);tag="FOCUS"
  tag_box=draw.textbbox((0,0),tag,font=tag_font)
  tag_width=tag_box[2]-tag_box[0]+24;tag_height=tag_box[3]-tag_box[1]+14
  tag_x=min(max(8,left),WIDTH-tag_width-8);tag_y=max(10,top-tag_height-8)
  draw.rounded_rectangle((tag_x,tag_y,tag_x+tag_width,tag_y+tag_height),radius=9,fill=(9,119,112,245))
  draw.text((tag_x+12,tag_y+5),tag,font=tag_font,fill=(255,255,255,255))
 outer=Image.new("RGB",(WIDTH,HEIGHT),(7,24,37));outer.paste(screen,(0,0))
 panel=ImageDraw.Draw(outer,"RGBA")
 panel.rectangle((0,SCREEN_HEIGHT,WIDTH,HEIGHT),fill=(7,24,37,255))
 label_font=ImageFont.truetype(FONT_BOLD,18)
 caption_font=ImageFont.truetype(FONT_BOLD,27)
 label="CHAPTER "+str(chapter_number).zfill(2)+" / "+str(len(CHAPTERS)).zfill(2)+"   "+chapter_title.upper()
 panel.text((28,SCREEN_HEIGHT+18),label,font=label_font,fill=(95,222,208,255))
 lines=wrap_text(panel,caption,caption_font,WIDTH-56)
 while len(lines)>3 and caption_font.size>21:
  caption_font=ImageFont.truetype(FONT_BOLD,caption_font.size-1)
  lines=wrap_text(panel,caption,caption_font,WIDTH-56)
 line_height=caption_font.size+7
 if len(lines)>3:
  lines=lines[:3]
  while lines[-1] and panel.textbbox((0,0),lines[-1]+"…",font=caption_font)[2]>WIDTH-56:lines[-1]=lines[-1][:-1]
  lines[-1]=lines[-1].rstrip()+"…"
 panel.multiline_text((28,SCREEN_HEIGHT+54),"\n".join(lines),font=caption_font,fill=(255,255,255,255),spacing=6)
 panel.text((WIDTH-28,HEIGHT-16),"MEDSTOCK ALERT  ·  SAMPLE DATA ONLY",font=ImageFont.truetype(FONT_REG,14),fill=(164,190,202,255),anchor="rs")
 outer.save(output_path,optimize=True)

def pad_wav(source,destination,silence_seconds):
 with wave.open(str(source),"rb") as src:
  params=src.getparams();frames=src.readframes(src.getnframes())
 silence_frames=int(round(params.framerate*silence_seconds))
 silence=b"\0"*(silence_frames*params.nchannels*params.sampwidth)
 with wave.open(str(destination),"wb") as out:
  out.setparams(params);out.writeframes(frames);out.writeframes(silence)
 return (len(frames)+len(silence))/(params.framerate*params.nchannels*params.sampwidth)

def vtt_time(seconds):
 millis=max(0,int(round(seconds*1000)))
 hours,millis=divmod(millis,3600000);minutes,millis=divmod(millis,60000);secs,millis=divmod(millis,1000)
 return f"{hours:02d}:{minutes:02d}:{secs:02d}.{millis:03d}"

def quote_concat_path(path):
 return str(path).replace("'","'\\''")

def main():
 OUT.mkdir(parents=True,exist_ok=True);prepare_preview()
 port=reserve_port()
 server=subprocess.Popen([sys.executable,"-m","http.server",str(port),"--bind","127.0.0.1"],cwd=PREVIEW,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 page_errors=[];captured_frames=[];audio_parts=[];caption_cues=[];chapter_metadata=[];timeline=0.0
 try:
  base_url=f"http://medstock-preview.invalid:{port}/index.html"
  wait_for_server(f"http://127.0.0.1:{port}/index.html",server)
  with sync_playwright() as playwright:
   browser=playwright.chromium.launch(headless=True,args=["--no-sandbox","--disable-dev-shm-usage","--host-resolver-rules=MAP medstock-preview.invalid 127.0.0.1"])
   context=browser.new_context(viewport={"width":VIEWPORT_WIDTH,"height":VIEWPORT_HEIGHT},device_scale_factor=1,is_mobile=True,has_touch=True,service_workers="block")
   page=context.new_page();page.on("pageerror",lambda error:page_errors.append(str(error)))
   page.add_init_script("""
    window.__MEDSTOCK_TOUR_CAPTURE__=true;
    localStorage.setItem('medstock-auth-public-config-v1',JSON.stringify({url:'https://xvsagsfuejuzfkkysdgv.supabase.co',anonKey:'sb_publishable_tour_preview'}));
    localStorage.setItem('medstock_privacy_policy_acceptance_v1',JSON.stringify({version:'2026-12-27-terms-v1',acceptedAt:new Date().toISOString(),documents:['privacy','terms']}));
    localStorage.setItem('medstock-first-run-tour-offer-v1','skipped');
   """)
   page.goto(base_url,wait_until="domcontentloaded",timeout=60000)
   wait_for_main(page);sample_batch_id=create_sample_inventory(page);page_errors.clear()
   for chapter_index,chapter in enumerate(CHAPTERS,start=1):
    prepare_chapter(page,chapter["setup"],sample_batch_id)
    chapter_start=timeline
    for shot_index,(selector,spoken_text) in enumerate(chapter["shots"],start=1):
     if chapter["setup"]=="dispatch" and shot_index>=3:
      page.locator("#stockActionForm select[name='type']").select_option("returned")
      page.wait_for_timeout(150)
     box=locate_target(page,selector)
     screenshot=TMP/f"screen_{chapter_index:02d}_{shot_index:02d}.png"
     page.screenshot(path=str(screenshot),full_page=False,animations="disabled")
     frame=TMP/f"frame_{chapter_index:02d}_{shot_index:02d}.png"
     make_portrait_frame(screenshot,box,chapter_index,chapter["title"],spoken_text,frame)
     source_audio=TMP/f"voice_{chapter_index:02d}_{shot_index:02d}.wav"
     padded_audio=TMP/f"voice_padded_{chapter_index:02d}_{shot_index:02d}.wav"
     run(["espeak","-v","en-us+f3","-s",str(SPEECH_RATE),"-p","48","-a","170","-w",str(source_audio),spoken_text])
     pause=CHAPTER_PAUSE if shot_index==len(chapter["shots"]) else SENTENCE_PAUSE
     segment_duration=pad_wav(source_audio,padded_audio,pause)
     start=timeline;end=timeline+segment_duration
     caption_cues.append({"start":start,"end":end-0.06,"text":spoken_text})
     timeline=end;captured_frames.append((frame,segment_duration));audio_parts.append(padded_audio)
    chapter_metadata.append({"title":chapter["title"],"time":round(chapter_start,3),"end":round(timeline,3)})
    print(f"Captured chapter {chapter_index}/{len(CHAPTERS)}: {chapter['title']}")
   browser.close()
  if page_errors:
   raise RuntimeError("Application JavaScript errors while recording app screens:\n"+"\n".join(page_errors[:12]))
  video_list=TMP/"video-frames.ffconcat"
  with video_list.open("w",encoding="utf-8") as listing:
   listing.write("ffconcat version 1.0\n")
   for frame,duration in captured_frames:
    listing.write("file '"+quote_concat_path(frame)+"'\n")
    listing.write(f"duration {duration:.6f}\n")
   listing.write("file '"+quote_concat_path(captured_frames[-1][0])+"'\n")
  audio_list=TMP/"audio-files.ffconcat"
  with audio_list.open("w",encoding="utf-8") as listing:
   listing.write("ffconcat version 1.0\n")
   for part in audio_parts:listing.write("file '"+quote_concat_path(part)+"'\n")
  full_audio=TMP/"watch-tour-audio.wav"
  run(["ffmpeg","-y","-hide_banner","-loglevel","error","-f","concat","-safe","0","-i",str(audio_list),"-c:a","pcm_s16le",str(full_audio)])
  destination=OUT/"medstock-app-tour.mp4"
  run(["ffmpeg","-y","-hide_banner","-loglevel","error","-f","concat","-safe","0","-i",str(video_list),
       "-i",str(full_audio),"-map","0:v:0","-map","1:a:0","-vf",f"fps={FPS},format=yuv420p","-fps_mode","cfr","-r",str(FPS),
       "-c:v","libx264","-preset","medium","-crf","22","-threads","2","-c:a","aac","-b:a","112k","-ac","1","-ar","22050",
       "-movflags","+faststart","-shortest",str(destination)])
  shutil.copy2(captured_frames[0][0],OUT/"medstock-app-tour-poster.png")
  vtt=["WEBVTT",""]
  for cue in caption_cues:vtt.extend([f"{vtt_time(cue['start'])} --> {vtt_time(cue['end'])}",cue["text"],""])
  (OUT/"medstock-app-tour-captions.vtt").write_text("\n".join(vtt),encoding="utf-8")
  metadata={"version":2,"duration_seconds":round(timeline,3),"speech_words_per_minute":SPEECH_RATE,"chapters":chapter_metadata}
  (OUT/"medstock-app-tour-chapters.json").write_text(json.dumps(metadata,indent=2),encoding="utf-8")
  for folder in (ROOT,ROOT/"www",ROOT/"public"):
   asset_dir=Path(folder)/"media";asset_dir.mkdir(parents=True,exist_ok=True)
   for name in ["medstock-app-tour.mp4","medstock-app-tour-poster.png","medstock-app-tour-captions.vtt","medstock-app-tour-chapters.json"]:
    source_asset=(OUT/name).resolve()
    destination_asset=(asset_dir/name).resolve()
    if source_asset != destination_asset:
     shutil.copy2(source_asset,destination_asset)
  print(f"Created portrait {WIDTH}x{HEIGHT} offline tour with {len(CHAPTERS)} chapters, {len(caption_cues)} timed captions, {SPEECH_RATE} WPM narration and {timeline:.1f} seconds total.")
  print(f"Video: {destination.stat().st_size:,} bytes.")
 finally:
  server.terminate()
  try:server.wait(timeout=5)
  except subprocess.TimeoutExpired:server.kill()

if __name__=="__main__":main()
