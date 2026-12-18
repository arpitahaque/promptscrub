"""End-to-end test of the bar above the message box: one-click Redact,
placeholder chips (hover preview, x to show the real value), the optional
note for the AI, and the quick presets in the popup.
Run: PS_BROWSER=chromium python3 test/bar_test.py"""
import os, sys, tempfile
from playwright.sync_api import sync_playwright
CHANNEL = None if os.environ.get("PS_BROWSER") == "chromium" else "chrome"
EXT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "extension"))
SHOTS = os.environ.get("PS_SHOTS", "/tmp")

# Dark, ChatGPT-like composer so screenshots look like the real thing.
PAGE = """<!doctype html><html><body style="margin:0;background:#212121;color:#ececec;font-family:system-ui">
<div style="max-width:760px;margin:180px auto 0;padding:0 16px">
 <h2 style="text-align:center;font-weight:500">What should we work on?</h2>
 <div style="background:#303030;border-radius:28px;padding:16px 20px 52px;margin-top:24px">
  <div id="pm" contenteditable="true" style="outline:none;min-height:48px;line-height:24px"></div>
 </div>
 <button data-testid="send-button" id="send" style="margin-top:8px">Send</button>
 <div id="sent"></div>
</div>
<script>
 document.getElementById('pm').addEventListener('paste', e => { e.preventDefault();
   document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); });
 document.getElementById('send').addEventListener('click', () => { window.__sent = document.getElementById('pm').innerText; });
</script></body></html>"""

DRAFT = ("Please review client onboarding for Michael Scott (m.scott@dunder.com, +1 555-0199, SSN 000-12-3456). "
         "Home address: 1725 Slough Ave, Scranton, PA 18503. Date of birth: 03/15/1965.")
results = []
def check(name, cond):
    results.append((name, bool(cond))); print(("PASS " if cond else "FAIL ") + name)

with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(tempfile.mkdtemp(), channel=CHANNEL, headless=False,
        viewport={"width": 1100, "height": 700}, args=["--headless=new", f"--disable-extensions-except={EXT}", f"--load-extension={EXT}"])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    ext_id = sw.url.split("/")[2]
    # First install opens the welcome page; check it, then close it.
    for _ in range(20):
        if any("welcome.html" in pg.url for pg in ctx.pages): break
        ctx.pages[0].wait_for_timeout(200)
    check("welcome page opens on install", any("welcome.html" in pg.url for pg in ctx.pages))
    for pg in list(ctx.pages):
        if "welcome.html" in pg.url: pg.close()
    page = ctx.pages[0]
    page.bring_to_front()
    page.route("https://chatgpt.com/**", lambda r: r.fulfill(status=200, content_type="text/html", body=PAGE))
    page.goto("https://chatgpt.com/")
    page.wait_for_timeout(1200)
    cdp = ctx.new_cdp_session(page)

    # The UI sits in a closed shadow root that page scripts cannot reach;
    # DevTools can, so the test finds controls through it.
    def find(cls, text=None):
        root = cdp.send("DOM.getDocument", {"depth": -1, "pierce": True})["root"]
        hits = []
        def walk(n):
            a = n.get("attributes", [])
            attrs = dict(zip(a[::2], a[1::2]))
            if cls in attrs.get("class", "").split():
                hits.append(n)
            for k in ("children", "shadowRoots"):
                for c in n.get(k, []): walk(c)
        walk(root)
        if text is not None:
            hits = [h for h in hits if text in cdp.send("DOM.getOuterHTML", {"nodeId": h["nodeId"]})["outerHTML"]]
        return hits
    def center(node):
        q = cdp.send("DOM.getBoxModel", {"nodeId": node["nodeId"]})["model"]["border"]
        return (q[0] + q[4]) / 2, (q[1] + q[5]) / 2
    def html(node): return cdp.send("DOM.getOuterHTML", {"nodeId": node["nodeId"]})["outerHTML"]
    state = lambda a: page.evaluate(f"document.getElementById('promptscrub-host').hasAttribute('{a}')")
    def box(): return page.inner_text("#pm")
    def badge():
        return sw.evaluate("""async () => { const [t] = await chrome.tabs.query({active: true, lastFocusedWindow: true});
            return [await chrome.action.getBadgeText({tabId: t.id}), await chrome.action.getBadgeBackgroundColor({tabId: t.id})]; }""")

    # 1. Typing sensitive data shows the bar with a count and Redact.
    page.focus("#pm"); page.keyboard.type(DRAFT); page.wait_for_timeout(700)
    check("bar shows sensitive count", state("data-badge") and "7 sensitive" in html(find("count")[0]))
    page.screenshot(path=f"{SHOTS}/bar_before.png")
    b = badge(); check("toolbar badge shows red 7", b[0] == "7" and b[1][:3] == [212, 52, 44])

    # 2. One click on Redact replaces everything, with no panel.
    x, y = center(find("redact")[0]); page.mouse.click(x, y); page.wait_for_timeout(900)
    t = box()
    check("one-click redact", "[NAME_1]" in t and "[SSN_1]" in t and "[PHONE_1]" in t and "Scott" not in t and "0199" not in t)
    check("no review panel for one-click", not state("data-panel"))
    check("chips shown, count gone", state("data-chips") and not state("data-badge"))
    check("seven chips (5 shown + more)", len(find("chip")) == 5 and "+2" in html(find("more")[0]))
    check("note is off by default", "square brackets" not in t)
    page.screenshot(path=f"{SHOTS}/bar_chips.png")
    b = badge(); check("toolbar badge turns green with hidden count", b[0] == "7" and b[1][:3] == [16, 163, 127])

    # 3. Hover previews the real value on PromptScrub's own UI only.
    chip = find("chip", "[NAME_1]")[0]
    page.mouse.move(*center(chip)); page.wait_for_timeout(300)
    check("hover shows real value", "Michael Scott" in html(find("tip")[0]) and "show" in html(find("tip")[0]).split(">")[0])
    check("page never sees the real value", "Michael" not in page.content())
    page.screenshot(path=f"{SHOTS}/bar_hover.png")
    page.mouse.move(10, 10); page.wait_for_timeout(300)

    # 4. x on the email chip puts the real email back and stops flagging it.
    xbtn = [n for n in find("x") if "[EMAIL_1]" in html(n)][0]
    page.mouse.click(*center(xbtn)); page.wait_for_timeout(1000)
    t = box()
    check("x restores just that value", "m.scott@dunder.com" in t and "[EMAIL_1]" not in t and "[NAME_1]" in t)
    check("restored value is not flagged again", not state("data-badge"))
    page.click("#send"); page.wait_for_timeout(500)
    check("send goes through with only the chosen value", page.evaluate("window.__sent") and "dunder" in page.evaluate("window.__sent") and "Scott" not in page.evaluate("window.__sent"))

    # 5. Optional note for the AI, and the box can be fully cleared.
    sw.evaluate("chrome.storage.sync.set({aiNote: true})"); page.wait_for_timeout(400)
    page.evaluate("document.getElementById('pm').innerHTML=''")
    page.focus("#pm"); page.keyboard.type("Email Kevin Okafor at kevin@acme.io about the visit."); page.wait_for_timeout(700)
    page.mouse.click(*center(find("redact")[0])); page.wait_for_timeout(900)
    t = box()
    check("note added once when on", t.count("square brackets") == 1 and "[EMAIL_" in t)
    check("note has no product name", "PromptScrub" not in t)
    page.keyboard.type(" Also cc kevin@acme.io"); page.wait_for_timeout(700)
    page.mouse.click(*center(find("redact")[0])); page.wait_for_timeout(900)
    check("note not repeated", box().count("square brackets") == 1)

    # 6. Turning the bar off hides the buttons and chips but keeps the warning.
    sw.evaluate("chrome.storage.sync.set({inlineBar: false, aiNote: false})"); page.wait_for_timeout(400)
    page.evaluate("document.getElementById('pm').innerHTML=''")
    page.focus("#pm"); page.keyboard.type("SSN 512-48-9921"); page.wait_for_timeout(700)
    red = find("redact")[0]
    check("bar off: count stays, Redact hidden", state("data-badge") and "hidden" in html(red))
    sw.evaluate("chrome.storage.sync.set({inlineBar: true})")

    # 6b. Undo after one-click Redact puts the original text back.
    page.evaluate("document.getElementById('pm').innerHTML=''")
    page.focus("#pm"); page.keyboard.type("Card 4111 1111 1111 1111 please"); page.wait_for_timeout(700)
    page.mouse.click(*center(find("redact")[0])); page.wait_for_timeout(900)
    check("undo offered after redact", state("data-undo") and "[CREDIT_CARD_" in box())
    page.mouse.click(*center(find("undo")[0])); page.wait_for_timeout(900)
    check("undo restores original", "4111 1111 1111 1111" in box() and "[CREDIT_CARD_" not in box())

    # 6c. Your words: always hide and never flag.
    sw.evaluate("chrome.storage.sync.set({customHide: ['Project Bluebird', 'Acme'], neverFlag: ['Jordan Peterson']})"); page.wait_for_timeout(400)
    page.evaluate("document.getElementById('pm').innerHTML=''")
    page.focus("#pm"); page.keyboard.type("Project Bluebird for Acme, email kevin@acme.io. Quote from Jordan Peterson."); page.wait_for_timeout(700)
    page.mouse.click(*center(find("redact")[0])); page.wait_for_timeout(900)
    t = box()
    check("always-hide words become CUSTOM", "[CUSTOM_" in t and "Bluebird" not in t and "Acme," not in t)
    check("email containing a custom word is fully hidden", "[EMAIL_" in t and "acme.io" not in t)
    check("never-flag word is left alone", "Jordan Peterson" in t)
    sw.evaluate("chrome.storage.sync.set({customHide: [], neverFlag: []})")

    # 6d. Pause on this site: no warnings, badge OFF; resume brings them back.
    sw.evaluate("chrome.storage.sync.set({pausedSites: ['chatgpt.com']})"); page.wait_for_timeout(500)
    page.evaluate("document.getElementById('pm').innerHTML=''")
    page.focus("#pm"); page.keyboard.type("SSN 512-48-9921"); page.wait_for_timeout(800)
    check("paused site: nothing flagged", not state("data-badge"))
    check("paused site: badge OFF", badge()[0] == "OFF")
    page.click("#send"); page.wait_for_timeout(400)
    check("paused site: send not blocked", not state("data-panel"))
    sw.evaluate("chrome.storage.sync.set({pausedSites: []})"); page.wait_for_timeout(500)
    page.focus("#pm"); page.keyboard.type(" "); page.wait_for_timeout(700)
    check("resumed site: flagged again", state("data-badge") and badge()[0] == "1")

    # 6f. Right-click > Redact / Always hide on selected text in the box.
    def select_in_box(word):
        page.evaluate("""(w) => { const ed = document.getElementById('pm'); ed.focus();
            const walker = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT); let n;
            while ((n = walker.nextNode())) { const i = n.nodeValue.indexOf(w); if (i >= 0) {
              const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + w.length);
              const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); return; } } }""", word)
    def menu(item):
        sw.evaluate("""async (item) => { const [t] = await chrome.tabs.query({active: true, lastFocusedWindow: true});
            handleMenu({menuItemId: item, editable: true, frameId: 0}, t); }""", item)
        page.wait_for_timeout(700)
    page.evaluate("document.getElementById('pm').innerHTML=''")
    page.focus("#pm"); page.keyboard.type("Launch plan for Project Falcon with Dana Whitfield next week."); page.wait_for_timeout(500)
    select_in_box("Project Falcon"); menu("ps-redact")
    t = box()
    check("menu: Redact hides the selection as one placeholder", "[CUSTOM_" in t and "Falcon" not in t and "Launch plan for [CUSTOM_" in t)
    check("menu: Redact offers Undo", state("data-undo"))
    select_in_box("Dana Whitfield"); menu("ps-redact")
    check("menu: a selected name gets a typed placeholder", "[NAME_" in box() and "Whitfield" not in box())
    page.evaluate("document.getElementById('pm').innerHTML=''")
    page.focus("#pm"); page.keyboard.type("Ship Orion-7 to beta. Orion-7 notes attached."); page.wait_for_timeout(500)
    select_in_box("Orion-7"); menu("ps-always")
    saved = sw.evaluate("new Promise(r => chrome.storage.sync.get({customHide: []}, s => r(s.customHide)))")
    check("menu: Always hide saves the word", "Orion-7" in saved)
    page.wait_for_timeout(500)
    check("menu: other copies are flagged after Always hide", state("data-badge"))
    sw.evaluate("chrome.storage.sync.set({customHide: []})"); page.wait_for_timeout(300)
    page.evaluate("getSelection().removeAllRanges()"); menu("ps-redact")
    check("menu: nothing selected changes nothing", "Orion-7 notes" in box())

    # 6g. Selecting text in the box shows a small Redact bar next to it.
    page.evaluate("document.getElementById('pm').innerHTML=''")
    page.focus("#pm"); page.keyboard.type("Budget for Project Heron is final."); page.wait_for_timeout(500)
    select_in_box("Project Heron"); page.wait_for_timeout(450)
    check("selection bar appears for selected text", state("data-selbar"))
    check("bar above the box hides while text is selected", "sel-hide" in html(find("bar")[0]).split(">")[0])
    page.screenshot(path=f"{SHOTS}/selbar.png")
    page.mouse.click(*center(find("sb-redact")[0])); page.wait_for_timeout(800)
    check("selection bar Redact hides the selection", "[CUSTOM_" in box() and "Heron" not in box())
    check("selection bar closes after use", not state("data-selbar"))
    page.evaluate("getSelection().removeAllRanges()"); page.wait_for_timeout(400)
    check("no bar without a selection", not state("data-selbar"))
    select_in_box("Budget for"); page.wait_for_timeout(450)
    page.mouse.click(*center(find("sb-always")[0])); page.wait_for_timeout(800)
    saved = sw.evaluate("new Promise(r => chrome.storage.sync.get({customHide: []}, s => r(s.customHide)))")
    check("selection bar Always hide saves the word", "Budget for" in saved and "Budget" not in box())
    sw.evaluate("chrome.storage.sync.set({customHide: [], inlineBar: false})"); page.wait_for_timeout(300)
    page.focus("#pm"); page.keyboard.type(" Extra words here"); select_in_box("Extra words"); page.wait_for_timeout(450)
    check("selection bar follows the chat-box buttons setting", not state("data-selbar"))
    sw.evaluate("chrome.storage.sync.set({inlineBar: true})"); page.evaluate("getSelection().removeAllRanges()"); page.wait_for_timeout(300)

    # 6e. Panel buttons always stay inside the panel (wide fonts, narrow windows).
    def buttons_inside():
        pb = cdp.send("DOM.getBoxModel", {"nodeId": find("panel")[0]["nodeId"]})["model"]["border"]
        for b in find("btn"):
            q = cdp.send("DOM.getBoxModel", {"nodeId": b["nodeId"]})["model"]["border"]
            if q[0] < pb[0] - 0.5 or q[4] > pb[4] + 0.5 or q[1] < pb[1] - 0.5 or q[5] > pb[5] + 0.5: return False
        return True
    def paste_panel():
        page.evaluate("document.getElementById('pm').innerHTML=''"); page.focus("#pm")
        page.evaluate("""() => { const dt = new DataTransfer(); dt.setData('text/plain', 'Patient John Smith, SSN 512-48-9921');
            document.getElementById('pm').dispatchEvent(new ClipboardEvent('paste', {clipboardData: dt, bubbles: true, cancelable: true})); }""")
        page.wait_for_timeout(500)
    for width in (1100, 420, 340):
        page.set_viewport_size({"width": width, "height": 700}); page.wait_for_timeout(200)
        paste_panel()
        ok = state("data-panel") and buttons_inside()
        if width == 340: page.screenshot(path=f"{SHOTS}/panel_narrow.png")
        check(f"panel buttons fit inside the panel at {width}px", ok)
        page.keyboard.press("Escape"); page.wait_for_timeout(200)
    page.set_viewport_size({"width": 1100, "height": 700})

    # 7. Pausing shows OFF on the toolbar icon; turning on brings the count back.
    sw.evaluate("chrome.storage.sync.set({enabled: false})"); page.wait_for_timeout(600)
    check("toolbar badge OFF when paused", badge()[0] == "OFF")
    sw.evaluate("chrome.storage.sync.set({enabled: true})"); page.wait_for_timeout(600)
    check("toolbar badge back when on", badge()[0] not in ("OFF", ""))

    # 8. Popup presets switch the boxes and keep secrets on.
    pp = ctx.new_page(); pp.set_viewport_size({"width": 360, "height": 560})
    pp.goto(f"chrome-extension://{ext_id}/popup.html"); pp.wait_for_timeout(500)
    check("popup opens on Protect tab", pp.is_visible("#sendGuard + .track") and not pp.is_visible("#presets"))
    pp.screenshot(path=f"{SHOTS}/popup_protect.png")
    check("protect tab fits without scrolling", pp.evaluate("(() => { const m = document.querySelector('main'); return m.scrollHeight <= m.clientHeight + 1; })()"))
    # Also with a wider font (DejaVu Sans, the default on many Linux systems).
    pp.add_style_tag(content="body, body * { font-family: 'DejaVu Sans', sans-serif !important; }"); pp.wait_for_timeout(150)
    check("protect tab fits with a wide font", pp.evaluate("(() => { const m = document.querySelector('main'); return m.scrollHeight <= m.clientHeight + 1; })()"))
    pp.reload(); pp.wait_for_timeout(400)
    pp.click("#tab-detect"); pp.wait_for_timeout(200)
    pp.click("button.preset:has-text('Developer')"); pp.wait_for_timeout(300)
    dis = sw.evaluate("new Promise(r => chrome.storage.sync.get({disabledTypes: []}, s => r(s.disabledTypes)))")
    check("developer preset turns off names, keeps secrets", "NAME" in dis and "API_KEY" not in dis and "PASSWORD" not in dis)
    check("preset shows as active", pp.get_attribute("button.preset:has-text('Developer')", "aria-pressed") == "true")
    pp.screenshot(path=f"{SHOTS}/popup_presets.png")
    pp.click("button.preset:has-text('Everything')"); pp.wait_for_timeout(300)
    dis = sw.evaluate("new Promise(r => chrome.storage.sync.get({disabledTypes: []}, s => r(s.disabledTypes)))")
    check("everything preset turns all back on", dis == [])
    pp.click("#tab-tools"); pp.wait_for_timeout(200)
    pp.fill("#try", "Call Priya Patel at +1 555-0199")
    check("tools tab: try it redacts", "[NAME_1]" in pp.inner_text("#out") and "[PHONE_1]" in pp.inner_text("#out"))
    pp.screenshot(path=f"{SHOTS}/popup_tools.png")
    pp.reload(); pp.wait_for_timeout(500)
    check("popup remembers last tab", pp.is_visible("#openCleaner"))
    pp.click("#tab-protect")
    # 9. Welcome page works on its own.
    wp = ctx.new_page(); wp.goto(f"chrome-extension://{ext_id}/welcome.html"); wp.wait_for_timeout(400)
    out = wp.inner_text("#out")
    check("welcome demo redacts", "[NAME_1]" in out and "[SSN_1]" in out and "[API_KEY_1]" in out and "Priya" not in out)
    wp.set_viewport_size({"width": 1100, "height": 900}); wp.screenshot(path=f"{SHOTS}/welcome.png", full_page=True)
    ctx.close()

print(f"\n{sum(c for _, c in results)}/{len(results)} passed")
sys.exit(0 if all(c for _, c in results) else 1)
