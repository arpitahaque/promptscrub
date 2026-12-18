"""End-to-end test: load the real extension in Chrome and use it on a
mock AI chat page served at https://chatgpt.com (intercepted locally,
no network). Run: python3 test/browser_test.py"""
import os, sys, tempfile
from playwright.sync_api import sync_playwright
# Branded Chrome 137+ ignores --load-extension; CI uses Playwright's Chromium.
CHANNEL = None if os.environ.get("PS_BROWSER") == "chromium" else "chrome"

EXT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "extension"))
PAGE = """<!doctype html><html><body>
<h3>Mock chat</h3>
<textarea id="ta" rows="4" cols="80"></textarea>
<div id="pm" contenteditable="true" style="border:1px solid #999;min-height:60px"></div>
<div id="plain" contenteditable="true" style="border:1px solid #999;min-height:40px"></div>
<button data-testid="send-button" id="send">Send</button>
<div id="sent"></div>
<div id="reply"></div>
<script>
  // Imitates ProseMirror: handles paste itself.
  document.getElementById('pm').addEventListener('paste', e => {
    e.preventDefault();
    const t = e.clipboardData.getData('text/plain');
    document.execCommand('insertText', false, t);
  });
  const send = () => { const v = document.getElementById('ta').value || document.getElementById('pm').innerText;
    window.__sent = v; document.getElementById('sent').textContent = v;
    document.getElementById('reply').textContent = 'AI reply: I updated the note for ' + (v.match(/\\[NAME_\\d+\\]/)||[''])[0] + '.'; };
  document.getElementById('send').addEventListener('click', send);
  document.getElementById('ta').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
</script></body></html>"""

SECRET = "Patient John Smith, SSN 512-48-9921, email john.smith@gmail.com"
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
    close_welcome(ctx)
    page = ctx.new_page(); page.bring_to_front()
    page.route("https://chatgpt.com/**", lambda r: r.fulfill(status=200, content_type="text/html", body=PAGE))
    page.goto("https://chatgpt.com/c/test")
    page.wait_for_timeout(1500)

    def paste(sel, text):
        page.focus(sel)
        page.evaluate("""([sel, text]) => { const dt = new DataTransfer(); dt.setData('text/plain', text);
            document.querySelector(sel).dispatchEvent(new ClipboardEvent('paste', {clipboardData: dt, bubbles: true, cancelable: true})); }""", [sel, text])
        page.wait_for_timeout(400)

    ORDER = {"Paste redacted": 0, "Paste original": 1, "Redact now": 0, "Send anyway": 1}
    def panel_open():
        # The panel lives in a closed shadow root (so the AI site cannot read it);
        # the host element only exposes a data-panel flag.
        return page.evaluate("!!document.getElementById('promptscrub-host') && document.getElementById('promptscrub-host').hasAttribute('data-panel')")
    def click_panel(label):
        page.evaluate("document.getElementById('promptscrub-host').focus()")
        for _ in range(ORDER[label]):
            page.keyboard.press("Tab")
        page.keyboard.press("Enter")
        page.wait_for_timeout(500)

    # 1. Paste into textarea -> panel -> Paste redacted
    paste("#ta", SECRET)
    check("paste panel appears", panel_open())
    click_panel("Paste redacted")
    v = page.input_value("#ta")
    check("textarea gets redacted text", "[NAME_1]" in v and "[SSN_1]" in v and "512-48" not in v and "gmail" not in v)

    # 2. Send button click goes through when clean; reply placeholders are restored on screen
    page.click("#send"); page.wait_for_timeout(600)
    sent = page.evaluate("window.__sent")
    check("site receives only placeholders", "[SSN_1]" in sent and "512-48" not in sent and "John" not in sent)
    check("reply shows real name on screen", "John Smith" in page.inner_text("#reply"))
    # The highlight is drawn by the browser (no new elements): look for its green tint.
    import io
    from PIL import Image
    page.wait_for_timeout(300)
    img = Image.open(io.BytesIO(page.locator("#reply").screenshot())).convert("RGB")
    green = sum(1 for (r, g, b) in img.get_flattened_data() if g > r + 15 and g > b + 5)
    check("restored value is marked on screen (page elements untouched)",
          green > 30 and page.evaluate("document.getElementById('promptscrub-host').hasAttribute('data-marks') && document.querySelectorAll('#reply *').length === 0"))
    # Hovering the marked value explains it; leaving hides the tooltip.
    box = page.locator("#reply").bounding_box()
    text = page.inner_text("#reply"); i = text.index("John Smith")
    hit = False
    for dx in range(0, int(box["width"]), 6):
        page.mouse.move(box["x"] + dx, box["y"] + box["height"] / 2); page.wait_for_timeout(40)
        if page.evaluate("document.getElementById('promptscrub-host').hasAttribute('data-marktip')"): hit = True; break
    check("hover on a marked value shows the tooltip", hit)
    page.mouse.move(2, 2); page.wait_for_timeout(200)
    check("tooltip hides when the mouse leaves", not page.evaluate("document.getElementById('promptscrub-host').hasAttribute('data-marktip')"))

    # 3. Typing sensitive data then Enter -> blocked, Redact now
    page.fill("#ta", "")
    page.focus("#ta"); page.keyboard.type("my aws key is AKIAIOSFODNN7EXAMPLE")
    page.wait_for_timeout(500)
    page.keyboard.press("Enter"); page.wait_for_timeout(500)
    check("send blocked with secret", panel_open() and "AKIA" not in page.inner_text("#sent"))
    click_panel("Redact now")
    check("redact now replaces secret", "[API_KEY_1]" in page.input_value("#ta"))

    # 4. Send anyway path
    page.fill("#ta", "call me at 701-555-0142")
    page.click("#send"); page.wait_for_timeout(400)
    click_panel("Send anyway"); page.wait_for_timeout(500)
    check("send anyway sends original", "701-555-0142" in page.evaluate("window.__sent"))

    # 5. ProseMirror-like editor
    paste("#pm", SECRET)
    click_panel("Paste redacted")
    check("rich editor gets redacted text", "[NAME_1]" in page.inner_text("#pm") and "512-48" not in page.inner_text("#pm"))

    # 6. Plain contenteditable (no site paste handler) uses the fallback
    paste("#plain", "token sk-" + "proj-abcdefghijklmnopqrstuvwxyz123456")  # fake key, split for secret scanners
    click_panel("Paste redacted")
    check("plain editor gets redacted text", "[API_KEY_" in page.inner_text("#plain") and "sk-proj" not in page.inner_text("#plain"))

    # 7. Removing the sensitive text closes the panel and the badge
    page.fill("#ta", "")
    page.focus("#ta"); page.keyboard.type("text me at 701-555-0199")
    page.keyboard.press("Enter"); page.wait_for_timeout(500)
    state = lambda attr: page.evaluate(f"document.getElementById('promptscrub-host').hasAttribute('{attr}')")
    check("panel and badge shown for phone", state("data-panel") and state("data-badge"))
    page.focus("#ta"); page.keyboard.press("ControlOrMeta+a"); page.keyboard.press("ControlOrMeta+x"); page.wait_for_timeout(600)
    check("cut closes panel and badge", not state("data-panel") and not state("data-badge"))
    page.keyboard.type("text me at 701-555-0199 or 701-555-0123"); page.wait_for_timeout(500)
    page.keyboard.press("Enter"); page.wait_for_timeout(400)
    page.focus("#ta"); page.keyboard.press("End")
    for _ in range(16): page.keyboard.press("Backspace")
    page.wait_for_timeout(600)
    check("panel stays while one item remains", state("data-panel"))
    for _ in range(30): page.keyboard.press("Backspace")
    page.wait_for_timeout(600)
    check("panel closes when last item deleted", not state("data-panel"))

    # 8. Clean paste is untouched (no panel)
    page.fill("#ta", "")
    paste("#ta", "Explain how DMARC works in two sentences.")
    check("clean text: no panel", not panel_open())

    page.screenshot(path="/tmp/ps_test.png")
    ctx.close()

ok = all(c for _, c in results)
print(f"\n{sum(c for _, c in results)}/{len(results)} passed")
sys.exit(0 if ok else 1)
