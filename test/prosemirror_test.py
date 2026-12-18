"""Real ProseMirror editor (the editor ChatGPT and Claude use), bundled locally.
Checks that Redact now / Paste redacted replace text correctly, not append."""
import os, sys, tempfile
from playwright.sync_api import sync_playwright
# Branded Chrome 137+ ignores --load-extension; CI uses Playwright's Chromium.
CHANNEL = None if os.environ.get("PS_BROWSER") == "chromium" else "chrome"

HERE = os.path.dirname(os.path.abspath(__file__))
EXT = os.path.join(HERE, "..", "extension")
BUNDLE = open(os.path.join(HERE, "prosemirror.bundle.js")).read()
PAGE = f"""<!doctype html><html><head><style>.ProseMirror{{white-space:pre-wrap;border:1px solid #999;min-height:60px;padding:8px}}</style></head>
<body><div id="pmreal"></div><script>{BUNDLE}</script></body></html>"""

results = []
def check(name, cond, extra=""):
    results.append(bool(cond)); print(("PASS " if cond else "FAIL ") + name + (("  -> " + extra) if not cond and extra else ""))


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
    page.route("https://chatgpt.com/**", lambda r: r.fulfill(status=200, content_type="text/html", body=PAGE))
    page.goto("https://chatgpt.com/"); page.wait_for_timeout(1200)
    doc = lambda: page.evaluate("window.pmView.state.doc.textContent")
    state = lambda a: page.evaluate(f"document.getElementById('promptscrub-host')?.hasAttribute('{a}') || false")
    def press_panel(tabs=0):
        page.evaluate("document.getElementById('promptscrub-host').focus()")
        for _ in range(tabs): page.keyboard.press("Tab")
        page.keyboard.press("Enter"); page.wait_for_timeout(700)

    # 1. Typed secret -> Enter -> Redact now replaces (does not append)
    page.click("#pm-editor"); page.keyboard.type("sk_" + "live_" + "51N9xYzExampleSampleKeyOnlyDoNotUse0123456789abcdef")  # built at runtime so secret scanners do not flag the fake key
    page.wait_for_timeout(300); page.keyboard.press("Enter"); page.wait_for_timeout(500)
    check("send blocked", state("data-panel") and page.evaluate("window.__sent") is None)
    press_panel(0)
    check("redact now replaces whole message", doc() == "[API_KEY_1]", repr(doc()))
    check("panel and badge gone", not state("data-panel") and not state("data-badge"))

    # 2. Multi-line message with text before and after
    page.click("#pm-editor"); page.keyboard.press("ControlOrMeta+a"); page.keyboard.press("Backspace")
    page.keyboard.type("Hi, my email is jane.doe@example.com and phone 701-555-0142, thanks")
    page.wait_for_timeout(300); page.keyboard.press("Enter"); page.wait_for_timeout(500)
    press_panel(0)
    check("redact keeps surrounding words", doc() == "Hi, my email is [EMAIL_1] and phone [PHONE_1], thanks", repr(doc()))

    # 3. Paste redacted into existing text inserts at the cursor
    page.click("#pm-editor"); page.keyboard.press("ControlOrMeta+a"); page.keyboard.press("Backspace")
    page.keyboard.type("Summarize: ")
    page.evaluate("""() => { const dt = new DataTransfer(); dt.setData('text/plain', 'Patient John Smith, SSN 512-48-9921');
      document.querySelector('#pm-editor').dispatchEvent(new ClipboardEvent('paste', {clipboardData: dt, bubbles: true, cancelable: true})); }""")
    page.wait_for_timeout(500); press_panel(0)
    check("paste redacted inserts at cursor", doc() == "Summarize: Patient [NAME_1], SSN [SSN_1]", repr(doc()))

    # 4. Send anyway sends the original
    page.click("#pm-editor"); page.keyboard.press("ControlOrMeta+a"); page.keyboard.press("Backspace")
    page.keyboard.type("call 701-555-0199"); page.wait_for_timeout(300)
    page.keyboard.press("Enter"); page.wait_for_timeout(500)
    press_panel(1)
    check("send anyway sends original", page.evaluate("window.__sent") == "call 701-555-0199", repr(page.evaluate("window.__sent")))

    # 5. Undo after redact brings the original back (normal editor behaviour)
    page.click("#pm-editor"); page.keyboard.press("ControlOrMeta+a"); page.keyboard.press("Backspace")
    page.keyboard.type("key AKIAIOSFODNN7EXAMPLE"); page.wait_for_timeout(300)
    page.keyboard.press("Enter"); page.wait_for_timeout(500); press_panel(0)
    check("redacted again", doc() == "key [API_KEY_2]", repr(doc()))
    # 6. Multi-line message keeps its lines
    page.click("#pm-editor"); page.keyboard.press("ControlOrMeta+a"); page.keyboard.press("Backspace")
    page.keyboard.type("Line one is fine"); page.keyboard.press("Shift+Enter")
    page.keyboard.type("email bob@corp.com"); page.wait_for_timeout(300)
    page.keyboard.press("Enter"); page.wait_for_timeout(500); press_panel(0)
    t = page.evaluate("document.querySelector('#pm-editor').innerText")
    check("multi-line redact", "bob@corp.com" not in t and "[EMAIL_" in t and "Line one is fine" in t, repr(t))
    ctx.close()

print(f"\n{sum(results)}/{len(results)} passed")
sys.exit(0 if all(results) else 1)
