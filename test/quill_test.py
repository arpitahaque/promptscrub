"""Quill editor (used by Gemini's prompt box), loaded locally."""
import os, sys, tempfile
from playwright.sync_api import sync_playwright
# Branded Chrome 137+ ignores --load-extension; CI uses Playwright's Chromium.
CHANNEL = None if os.environ.get("PS_BROWSER") == "chromium" else "chrome"
HERE = os.path.dirname(os.path.abspath(__file__))
EXT = os.path.join(HERE, "..", "extension")
JS = open(os.path.join(HERE, "quill.min.js")).read()
CSS = open(os.path.join(HERE, "quill.core.css")).read()
PAGE = f"""<!doctype html><html><head><style>{CSS}</style></head><body><div id="q"></div>
<script>{JS}</script><script>window.q = new Quill('#q', {{}});</script></body></html>"""
results = []
def check(name, cond, extra=""):
    results.append(bool(cond)); print(("PASS " if cond else "FAIL ") + name + (("  -> " + extra) if not cond else ""))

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
    close_welcome(ctx)
    page = ctx.new_page(); page.bring_to_front()
    page.route("https://gemini.google.com/**", lambda r: r.fulfill(status=200, content_type="text/html", body=PAGE))
    page.goto("https://gemini.google.com/app"); page.wait_for_timeout(1200)
    text = lambda: page.evaluate("window.q.getText().trim()")
    def press_panel(tabs=0):
        page.evaluate("document.getElementById('promptscrub-host').focus()")
        for _ in range(tabs): page.keyboard.press("Tab")
        page.keyboard.press("Enter"); page.wait_for_timeout(700)
    page.click(".ql-editor"); page.keyboard.type("my ssn is 512-48-9921 ok"); page.wait_for_timeout(300)
    page.keyboard.press("Enter"); page.wait_for_timeout(500)
    press_panel(0)
    check("quill redact now replaces", text() == "my ssn is [SSN_1] ok", repr(text()))
    page.click(".ql-editor"); page.keyboard.press("ControlOrMeta+a"); page.keyboard.press("Backspace"); page.keyboard.type("Fix: ")
    page.evaluate("""() => { const dt = new DataTransfer(); dt.setData('text/plain', 'token ' + 'ghp' + '_abcdefghijklmnopqrstuvwxyz0123456789');
      document.querySelector('.ql-editor').dispatchEvent(new ClipboardEvent('paste', {clipboardData: dt, bubbles: true, cancelable: true})); }""")
    page.wait_for_timeout(500); press_panel(0)
    check("quill paste redacted", text() == "Fix: token [API_KEY_1]", repr(text()))
    ctx.close()
print(f"\n{sum(results)}/{len(results)} passed"); sys.exit(0 if all(results) else 1)
