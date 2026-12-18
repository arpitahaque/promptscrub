"""End-to-end test for PromptScrub's file features: the upload check on an AI
chat page, the "Clean a file" page (text, Word and PDF) and the keyboard
shortcut. Loads the real extension in Chrome; the chat page is a local mock
served at https://chatgpt.com (no network).
Run: PS_BROWSER=chromium python3 test/files_test.py"""
import io, os, tempfile, zipfile
from playwright.sync_api import sync_playwright

CHANNEL = None if os.environ.get("PS_BROWSER") == "chromium" else "chrome"
EXT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "extension"))

PAGE = """<!doctype html><html><body>
<h3>Mock chat with uploads</h3>
<textarea id="ta" rows="3" cols="60"></textarea>
<input type="file" id="file" multiple>
<div id="dz" style="width:300px;height:120px;border:2px dashed #999">Drop files here</div>
<script>
  window.__got = [];
  const take = async (files, how) => { for (const f of files) window.__got.push({ how, name: f.name, text: await f.text() }); };
  document.getElementById('file').addEventListener('change', e => take(e.target.files, 'picker'));
  const dz = document.getElementById('dz');
  dz.addEventListener('dragover', e => e.preventDefault());
  dz.addEventListener('drop', e => { e.preventDefault(); take(e.dataTransfer.files, 'drop'); });
</script></body></html>"""

CSV = "name,email,ssn\nJohn Smith,john.smith@gmail.com,512-48-9921\n"
ENV = "# prod\nAWS_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE\nDB_URL=postgres://admin:S3cretPass!@db.example.com:5432/app\n"
CLEAN = "Meeting notes: discuss the spring schedule and the reading list.\n"

def make_docx(paragraphs):
    W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
    body = "".join(f'<w:p><w:r><w:t xml:space="preserve">{p}</w:t></w:r></w:p>' for p in paragraphs)
    doc = f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="{W}"><w:body>{body}</w:body></w:document>'
    ct = ('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
          '<Default Extension="xml" ContentType="application/xml"/>'
          '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", ct)
        z.writestr("word/document.xml", doc)
    return buf.getvalue()

def make_pdf(lines):
    from reportlab.pdfgen import canvas
    buf = io.BytesIO()
    c = canvas.Canvas(buf)
    y = 780
    for line in lines:
        c.drawString(72, y, line); y -= 20
    c.save()
    return buf.getvalue()

DOCX = make_docx(["Referral letter", "Patient: Maria Garcia", "Phone: (612) 555-0147", "Card 4111 1111 1111 1111"])
PDF = make_pdf(["Intake form", "Name: Robert Johnson", "SSN: 512-48-9921", "Email: robert.j@example.org"])

results = []
def check(name, cond):
    results.append((name, bool(cond))); print(("PASS " if cond else "FAIL ") + name)


def close_welcome(ctx):
    """First install opens the welcome page in a new tab; close it like a user would."""
    import time
    for _ in range(20):
        if any("welcome.html" in pg.url for pg in ctx.pages): break
        time.sleep(0.2)
    for pg in list(ctx.pages):
        if "welcome.html" in pg.url: pg.close()

with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(tempfile.mkdtemp(), channel=CHANNEL, headless=False,
        args=["--headless=new", f"--disable-extensions-except={EXT}", f"--load-extension={EXT}"])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    ext_id = sw.url.split("/")[2]
    close_welcome(ctx)
    page = ctx.pages[0] if ctx.pages else ctx.new_page()
    page.bring_to_front()
    page.route("https://chatgpt.com/**", lambda r: r.fulfill(status=200, content_type="text/html", body=PAGE, headers={"Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; worker-src 'self'; connect-src 'self'"}))
    page.goto("https://chatgpt.com/c/files")
    page.wait_for_timeout(1500)

    def panel_open():
        return page.evaluate("!!document.getElementById('promptscrub-host') && document.getElementById('promptscrub-host').hasAttribute('data-panel')")
    def choose(index):  # 0 cleaned copy, 1 original, 2 cancel (focus starts on the first button)
        for _ in range(index):
            page.keyboard.press("Tab")
        page.keyboard.press("Enter")
        page.wait_for_timeout(700)
    def got():
        return page.evaluate("window.__got")
    def reset():
        page.evaluate("window.__got = []; document.getElementById('file').value = ''")

    # 1. File picker, CSV with personal data -> panel -> cleaned copy
    page.set_input_files("#file", files=[{"name": "patients.csv", "mimeType": "text/csv", "buffer": CSV.encode()}])
    page.wait_for_timeout(800)
    check("picker: panel opens for CSV with personal data", panel_open())
    check("picker: site gets nothing before a choice", got() == [])
    choose(0)
    g = got()
    check("picker: site gets one cleaned file", len(g) == 1 and g[0]["name"] == "patients.csv")
    check("picker: cleaned file has placeholders, no SSN or email",
          g and "[SSN_1]" in g[0]["text"] and "512-48-9921" not in g[0]["text"] and "gmail" not in g[0]["text"])

    # 2. Clean file goes straight through, no panel
    reset()
    page.set_input_files("#file", files=[{"name": "notes.txt", "mimeType": "text/plain", "buffer": CLEAN.encode()}])
    page.wait_for_timeout(800)
    g = got()
    check("picker: clean file passes with no panel", not panel_open() and len(g) == 1 and g[0]["text"] == CLEAN)

    # 3. Word document -> panel -> cleaned copy as .txt
    reset()
    page.set_input_files("#file", files=[{"name": "referral.docx",
        "mimeType": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "buffer": DOCX}])
    page.wait_for_timeout(900)
    check("picker: panel opens for Word file", panel_open())
    choose(0)
    g = got()
    check("picker: Word file becomes cleaned .txt", len(g) == 1 and g[0]["name"] == "referral.txt"
          and "Maria Garcia" not in g[0]["text"] and "4111" not in g[0]["text"] and "Referral letter" in g[0]["text"])

    # 4. Upload original keeps the file as it is
    reset()
    page.set_input_files("#file", files=[{"name": "patients.csv", "mimeType": "text/csv", "buffer": CSV.encode()}])
    page.wait_for_timeout(800)
    choose(1)
    g = got()
    check("picker: Upload original sends the original", len(g) == 1 and "512-48-9921" in g[0]["text"])

    # 5. Cancel sends nothing and clears the picker
    reset()
    page.set_input_files("#file", files=[{"name": "patients.csv", "mimeType": "text/csv", "buffer": CSV.encode()}])
    page.wait_for_timeout(800)
    choose(2)
    check("picker: Cancel sends nothing", got() == [] and page.evaluate("document.getElementById('file').files.length") == 0)

    # 6. Escape also cancels, and the next upload is still checked
    reset()
    page.set_input_files("#file", files=[{"name": "patients.csv", "mimeType": "text/csv", "buffer": CSV.encode()}])
    page.wait_for_timeout(800)
    page.keyboard.press("Escape"); page.wait_for_timeout(400)
    check("picker: Escape closes and sends nothing", not panel_open() and got() == [])
    page.set_input_files("#file", files=[{"name": "patients.csv", "mimeType": "text/csv", "buffer": CSV.encode()}])
    page.wait_for_timeout(800)
    check("picker: next upload after Escape is checked again", panel_open())
    choose(2)

    # 7. Drag and drop a .env file with secrets -> panel -> cleaned copy
    reset()
    page.evaluate("""(text) => { const dt = new DataTransfer(); dt.items.add(new File([text], '.env', {type: 'text/plain'}));
        document.getElementById('dz').dispatchEvent(new DragEvent('drop', {dataTransfer: dt, bubbles: true, cancelable: true})); }""", ENV)
    page.wait_for_timeout(900)
    check("drop: panel opens for .env with secrets", panel_open())
    choose(0)
    g = got()
    check("drop: site gets cleaned .env", len(g) == 1 and g[0]["how"] == "drop" and "AKIA" not in g[0]["text"]
          and "S3cretPass" not in g[0]["text"] and "# prod" in g[0]["text"])

    # 8. PDFs are read on the chat page too (PDF.js loaded from the extension,
    #    even under a strict page CSP) and become a cleaned .txt
    reset()
    page.set_input_files("#file", files=[{"name": "intake.pdf", "mimeType": "application/pdf", "buffer": PDF}])
    page.wait_for_timeout(2500)
    check("picker: panel opens for PDF with personal data", panel_open() and got() == [])
    choose(0)
    g = got()
    check("picker: PDF becomes cleaned .txt", len(g) == 1 and g[0]["name"] == "intake.txt"
          and "512-48-9921" not in g[0]["text"] and "Robert" not in g[0]["text"] and "Intake form" in g[0]["text"])
    reset()
    page.set_input_files("#file", files=[{"name": "clean.pdf", "mimeType": "application/pdf", "buffer": make_pdf(["Quarterly plan", "Ship the release"])}])
    page.wait_for_timeout(1500)
    check("picker: clean PDF passes straight through", not panel_open() and len(got()) == 1 and got()[0]["name"] == "clean.pdf")

    # 9. Keyboard shortcut (sent the way the background script sends it)
    page.fill("#ta", "Please call Priya Patel at 612-555-0198")
    page.focus("#ta")
    sw.evaluate("""async () => { const [t] = await chrome.tabs.query({active: true, currentWindow: true});
        await chrome.tabs.sendMessage(t.id, {type: 'promptscrub:scrub'}); }""")
    page.wait_for_timeout(800)
    v = page.input_value("#ta")
    check("shortcut: redacts the message box", "[NAME_" in v and "Priya" not in v and "612-555-0198" not in v)

    # 10. Clean a file page: CSV, Word and PDF
    cp = ctx.new_page()
    cp.goto(f"chrome-extension://{ext_id}/clean.html")
    cp.wait_for_timeout(800)
    cp.set_input_files("#pick", files=[
        {"name": "patients.csv", "mimeType": "text/csv", "buffer": CSV.encode()},
        {"name": "referral.docx", "mimeType": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "buffer": DOCX},
        {"name": "intake.pdf", "mimeType": "application/pdf", "buffer": PDF},
        {"name": "photo.png", "mimeType": "image/png", "buffer": b"\x89PNG\r\n"}])
    cp.wait_for_timeout(3000)
    cards = cp.evaluate("""() => [...document.querySelectorAll('.file')].map(c => ({
        name: c.querySelector('.fname').textContent, found: c.dataset.found, pre: (c.querySelector('pre') || {}).textContent || '' }))""")
    by = {c["name"]: c for c in cards}
    check("clean page: CSV checked", by.get("patients.csv", {}).get("found") not in (None, "0", "error"))
    check("clean page: Word file checked", by.get("referral.docx", {}).get("found") not in (None, "0", "error")
          and "Maria Garcia" not in by["referral.docx"]["pre"])
    pdf = by.get("intake.pdf", {})
    check("clean page: PDF text read and cleaned", pdf.get("found") not in (None, "0", "error")
          and "512-48-9921" not in pdf.get("pre", "") and "Intake form" in pdf.get("pre", ""))
    check("clean page: unsupported file shows a message", by.get("photo.png", {}).get("found") == "error")
    with cp.expect_download() as dl:
        cp.locator(".file", has_text="intake.pdf").locator("[data-dl]").click()
    d = dl.value
    path = d.path()
    check("clean page: download is a cleaned text copy", d.suggested_filename == "intake.cleaned.txt"
          and "512-48-9921" not in open(path, encoding="utf-8").read())

    ctx.close()

passed = sum(1 for _, ok in results if ok)
print(f"\n{passed}/{len(results)} passed")
raise SystemExit(0 if passed == len(results) else 1)
