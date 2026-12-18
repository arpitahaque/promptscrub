"""Builds the Chrome Web Store screenshots (1280x800) from the real extension
running on a neutral demo chat page. All data shown is made up.
Run: PS_BROWSER=chromium python3 store/make_screenshots.py"""
import io, os, sys, tempfile, time
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw, ImageFont
from reportlab.pdfgen import canvas

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
EXT = os.path.join(ROOT, "extension")
OUT = os.path.join(ROOT, "store")
CHANNEL = None if os.environ.get("PS_BROWSER") == "chromium" else "chrome"
GREEN = "#10a37f"

def page_html(caption):
    return f"""<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;background:#212121;color:#ececec;font-family:Inter,system-ui,sans-serif;height:100vh;overflow:hidden">
<div style="height:84px;background:{GREEN};color:#fff;display:flex;align-items:center;justify-content:center;font-size:30px;font-weight:700">{caption}</div>
<div id="thread" style="max-width:760px;margin:0 auto;padding:28px 16px 0;min-height:120px"></div>
<div style="max-width:760px;margin:0 auto;padding:0 16px">
 <h2 id="hello" style="text-align:center;font-weight:500;font-size:28px;margin:70px 0 24px">What can I help with?</h2>
 <div style="background:#303030;border-radius:26px;padding:18px 22px 54px">
  <div id="pm" contenteditable="true" style="outline:none;min-height:48px;line-height:26px;font-size:16px"></div>
 </div>
 <input type="file" id="file" style="display:none">
 <button data-testid="send-button" id="send" style="display:none">Send</button>
 <div style="text-align:center;color:#8e8e8e;font-size:12px;margin-top:10px">Demo page · PromptScrub running locally · all data is made up</div>
</div>
<script>
 document.getElementById('pm').addEventListener('paste', e => {{ e.preventDefault();
   document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); }});
</script></body></html>"""

def make_pdf(lines):
    b = io.BytesIO(); c = canvas.Canvas(b); y = 800
    for l in lines: c.drawString(72, y, l); y -= 20
    c.save(); return b.getvalue()

def font(size, bold=False):
    for f in (["/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf"] if bold else ["/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf"]):
        if os.path.exists(f): return ImageFont.truetype(f, size)
    return ImageFont.load_default()

with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(tempfile.mkdtemp(), channel=CHANNEL, headless=False,
        viewport={"width": 1280, "height": 800}, color_scheme="dark",
        args=["--headless=new", f"--disable-extensions-except={EXT}", f"--load-extension={EXT}"])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    ext_id = sw.url.split("/")[2]
    time.sleep(1.5)
    for pg in list(ctx.pages):
        if "welcome.html" in pg.url: pg.close()
    page = ctx.pages[0] if ctx.pages else ctx.new_page()
    page.bring_to_front()
    cdp = ctx.new_cdp_session(page)

    def find(cls, text=None):
        root = cdp.send("DOM.getDocument", {"depth": -1, "pierce": True})["root"]; hits = []
        def walk(n):
            a = n.get("attributes", []); attrs = dict(zip(a[::2], a[1::2]))
            if cls in attrs.get("class", "").split(): hits.append(n)
            for k in ("children", "shadowRoots"):
                for c in n.get(k, []): walk(c)
        walk(root)
        if text: hits = [h for h in hits if text in cdp.send("DOM.getOuterHTML", {"nodeId": h["nodeId"]})["outerHTML"]]
        return hits
    def center(n):
        q = cdp.send("DOM.getBoxModel", {"nodeId": n["nodeId"]})["model"]["border"]
        return (q[0] + q[4]) / 2, (q[1] + q[5]) / 2

    def scene(caption):
        page.route("https://chatgpt.com/**", lambda r: r.fulfill(status=200, content_type="text/html", body=page_html(caption)))
        page.goto("https://chatgpt.com/"); page.wait_for_timeout(900)
        page.unroute("https://chatgpt.com/**")

    DRAFT = "Write a referral letter for Maria Gonzalez (DOB 04/12/1988, maria.gonzalez@example.com, +1 555-0142). Her SSN is 512-48-9921."

    # 1. Live bar with one-click Redact
    scene("Catches private data as you type")
    page.focus("#pm"); page.keyboard.type(DRAFT); page.wait_for_timeout(900)
    page.screenshot(path=f"{OUT}/screenshot-1-live.png")

    # 2. After one click: placeholders + chips, hover preview
    scene("One click turns it into safe placeholders")
    page.focus("#pm"); page.keyboard.type(DRAFT); page.wait_for_timeout(800)
    page.mouse.click(*center(find("redact")[0])); page.wait_for_timeout(900)
    page.mouse.move(*center(find("chip", "[NAME_1]")[0])); page.wait_for_timeout(400)
    page.screenshot(path=f"{OUT}/screenshot-2-redacted.png")

    # 3. File guard
    scene("Checks PDF, Word and text files before upload")
    page.evaluate("document.getElementById('hello').style.marginTop = '330px'")
    page.focus("#pm")
    pdf = make_pdf(["Patient intake form", "Name: Robert Chen", "DOB: 07/22/1979   SSN: 512-48-9921",
                    "Email: robert.chen@example.com   Phone: (701) 555-0199", "Address: 1840 Maple Ave, Fargo, ND 58103"])
    page.set_input_files("#file", files=[{"name": "intake_form.pdf", "mimeType": "application/pdf", "buffer": pdf}])
    page.wait_for_timeout(2500)
    page.screenshot(path=f"{OUT}/screenshot-3-files.png")
    page.keyboard.press("Escape")

    # 4. Selection bar
    scene("Select any text to hide it")
    page.focus("#pm"); page.keyboard.type("Draft the launch email for Project Bluebird, our new client portal."); page.wait_for_timeout(500)
    page.evaluate("""() => { const ed = document.getElementById('pm'); const n = ed.firstChild; const i = n.nodeValue.indexOf('Project Bluebird');
        const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 16); const s = getSelection(); s.removeAllRanges(); s.addRange(r);
        document.dispatchEvent(new Event('selectionchange')); }""")
    page.wait_for_timeout(600)
    page.screenshot(path=f"{OUT}/screenshot-4-select.png")

    # 5. Real values back in the reply, marked, with tooltip
    scene("Replies show real values, on your screen only")
    page.focus("#pm"); page.keyboard.type("Summarize the case for Maria Gonzalez, email maria.gonzalez@example.com"); page.wait_for_timeout(700)
    page.mouse.click(*center(find("redact")[0])); page.wait_for_timeout(800)
    page.evaluate("""() => { document.getElementById('hello').remove();
        const t = document.getElementById('thread');
        t.innerHTML = '<div style="background:#303030;border-radius:18px;padding:10px 16px;margin-left:auto;width:fit-content;max-width:70%;font-size:15px;line-height:24px">' +
          document.getElementById('pm').innerText + '</div>' +
          '<div id="reply" style="font-size:16px;line-height:28px;margin-top:22px">Here is a short summary for [NAME_1]. I have kept the contact details as given: you can reach [NAME_1] at [EMAIL_1] to confirm the next appointment.</div>';
        document.getElementById('pm').innerHTML = ''; }""")
    page.wait_for_timeout(1500)
    box = page.locator("#reply").bounding_box()
    for dx in range(0, int(box["width"]), 8):
        page.mouse.move(box["x"] + dx, box["y"] + 14); page.wait_for_timeout(30)
        if page.evaluate("document.getElementById('promptscrub-host').hasAttribute('data-marktip')"): break
    page.wait_for_timeout(300)
    page.screenshot(path=f"{OUT}/screenshot-5-restore.png")

    # 6. Popup tabs, composed
    shots = []
    pp = ctx.new_page(); pp.set_viewport_size({"width": 360, "height": 560}); pp.emulate_media(color_scheme="dark")
    pp.goto(f"chrome-extension://{ext_id}/popup.html"); pp.wait_for_timeout(500)
    for tab in ("protect", "detect", "tools"):
        pp.click(f"#tab-{tab}"); pp.wait_for_timeout(250)
        if tab == "tools": pp.fill("#try", "Email jane.doe@example.com, SSN 512-48-9921"); pp.wait_for_timeout(200)
        shots.append(Image.open(io.BytesIO(pp.screenshot())).convert("RGB"))
    pp.click("#tab-protect")
    ctx.close()

img = Image.new("RGB", (1280, 800), "#212121")
d = ImageDraw.Draw(img)
d.rectangle([0, 0, 1280, 84], fill=GREEN)
cap = "Free, private, and you choose what to detect"
f = font(30, True); w = d.textlength(cap, font=f)
d.text(((1280 - w) / 2, 24), cap, font=f, fill="white")
x = (1280 - 3 * 360 - 2 * 40) // 2
for s in shots:
    img.paste(s, (x, 84 + (716 - 560) // 2 - 10)); x += 400
f2 = font(14)
for i, lbl in enumerate(["Protect", "Detect", "Tools"]):
    w = d.textlength(lbl, font=f2); cx = (1280 - 3 * 360 - 2 * 40) // 2 + i * 400 + 180
    d.text((cx - w / 2, 84 + (716 - 560) // 2 + 560 - 2), lbl, font=f2, fill="#a3a3a3")
img.save(f"{OUT}/screenshot-6-settings.png")
for fn in sorted(os.listdir(OUT)):
    if fn.endswith(".png"): print(fn, Image.open(os.path.join(OUT, fn)).size)
