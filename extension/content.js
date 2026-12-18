/*
 * PromptScrub content script.
 *
 * - Paste guard: when you paste text that contains personal or secret data
 *   into an AI chat box, offers to paste a redacted copy instead.
 * - Send guard: before a message is sent, warns if it still contains
 *   sensitive data and lets you redact it in one click.
 * - Live bar: above the box, shows how many sensitive items it holds, with
 *   one-click Redact, and chips for the placeholders already in it (hover
 *   to preview the real value, × to put it back).
 * - Restore: shows the original values in the AI's reply in place of the
 *   placeholders, on your screen only. The AI never sees them.
 * - File guard: checks text files and Word documents before the AI site
 *   receives them, and offers a cleaned copy instead.
 * - Shortcut: Alt+Shift+S redacts the message box in one step.
 *
 * Everything runs in this tab. The placeholder-to-value table lives only in
 * this script's memory and is gone when the tab is closed or reloaded.
 */
(() => {
  "use strict";
  if (window.__promptScrubLoaded) return;
  window.__promptScrubLoaded = true;

  const PS = globalThis.PromptScrub;
  const DEFAULTS = { enabled: true, pasteMode: "ask", sendGuard: true, restore: true, fileGuard: true, inlineBar: true, aiNote: false, disabledTypes: [],
    customHide: [], neverFlag: [], pausedSites: [] };
  let settings = Object.assign({}, DEFAULTS);
  const mapping = { byKey: {}, byToken: {}, counters: {} };
  let allowOnceText = null;

  // ------------------------------------------------------------ settings --
  // After the extension is reloaded or updated, a script left running in an
  // already-open tab loses access to chrome.* APIs ("Extension context
  // invalidated"). Every call goes through safe() so that never throws; the
  // old script keeps protecting with its last settings until the tab reloads.
  const alive = () => { try { return !!(chrome && chrome.runtime && chrome.runtime.id); } catch (_) { return false; } };
  function safe(fn) { if (!alive()) return; try { fn(); } catch (_) { /* context gone */ } }

  safe(() => {
    chrome.storage.sync.get(DEFAULTS, (s) => { if (s) settings = Object.assign({}, DEFAULTS, s); refreshBadge(); });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "sync") return;
      for (const k of Object.keys(changes)) settings[k] = changes[k].newValue;
      refreshBadge();
    });
  });

  function types() {
    return PS.TYPES.filter((t) => !(settings.disabledTypes || []).includes(t));
  }

  // Values the user chose to show again (with × on a chip) are left alone
  // in this tab from then on.
  const allowed = new Set();
  const keyOf = (f) => f.type + ":" + f.value;
  const never = () => new Set((settings.neverFlag || []).map((w) => String(w).trim().toLowerCase()));
  const opts = (extra) => {
    const nf = never();
    return Object.assign({
      types: types(),
      terms: settings.customHide || [],
      skip: (f) => allowed.has(keyOf(f)) || nf.has(f.value.trim().toLowerCase()),
    }, extra);
  };

  // Protection is on, and not paused for this website.
  const sitePaused = () => (settings.pausedSites || []).includes(location.hostname);
  const on = () => settings.enabled && !sitePaused();

  // Optional note for the AI (off by default). It names no product and uses
  // [NAME_N], which is never restored on screen.
  const AI_NOTE = "(Note: text in square brackets such as [NAME_N] stands for private details removed before sending. Please keep these placeholders exactly as written in your reply.)";
  const PLACEHOLDER = /\[[A-Z_]+_\d+\]/;
  function withNote(text, ed) {
    if (!settings.aiNote || !PLACEHOLDER.test(text) || text.includes(AI_NOTE) || (ed && readEditor(ed).includes(AI_NOTE))) return text;
    return text.replace(/\s+$/, "") + "\n\n" + AI_NOTE;
  }

  function bumpStats(n) {
    if (!n) return;
    safe(() => chrome.storage.local.get({ protectedCount: 0 }, (s) => safe(() => {
      if (chrome.runtime.lastError || !s) return;
      chrome.storage.local.set({ protectedCount: (s.protectedCount || 0) + n });
    })));
  }

  // ------------------------------------------------------- editor helpers --
  function editorOf(node) {
    if (!node || node.nodeType !== 1) node = node && node.parentElement;
    if (!node) return null;
    if (node.closest && node.closest("#promptscrub-host")) return null;
    if (node.tagName === "TEXTAREA" || (node.tagName === "INPUT" && /^(text|search|)$/i.test(node.type))) return node;
    const ce = node.closest && node.closest('[contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"]');
    return ce || null;
  }

  function readEditor(ed) {
    if (!ed) return "";
    if ("value" in ed && (ed.tagName === "TEXTAREA" || ed.tagName === "INPUT")) return ed.value;
    return ed.innerText.replace(/ /g, " ");
  }

  const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  const norm = (t) => t.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();

  function selectAllIn(ed) {
    const sel = window.getSelection();
    const r = document.createRange();
    r.selectNodeContents(ed);
    sel.removeAllRanges();
    sel.addRange(r);
  }

  // Rich editors (ProseMirror on ChatGPT and Claude, Lexical, Quill) keep their
  // own copy of the selection and update it a moment after the page's
  // selection changes. So: select, wait for the editor to catch up, then hand
  // it the new text as a paste (which it handles natively, keeping line
  // breaks). If that did not land, fall back to insertText, and check again.
  async function insertRich(ed, text, replaceAll) {
    ed.focus();
    if (replaceAll) { selectAllIn(ed); await frame(); await frame(); }
    const before = readEditor(ed);
    try {
      const dt = new DataTransfer();
      dt.setData("text/plain", text);
      const ev = new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true });
      ev.__promptScrub = true;
      ed.dispatchEvent(ev);
    } catch (_) { /* older browsers */ }
    await frame();
    if (readEditor(ed) === before) { document.execCommand("insertText", false, text); await frame(); }
    if (replaceAll && norm(readEditor(ed)) !== norm(text)) {
      // The editor ignored the selection: select again and overwrite.
      ed.focus(); selectAllIn(ed); await frame(); await frame();
      document.execCommand("insertText", false, text);
      await frame();
    }
    return norm(readEditor(ed)) === norm(text) || !replaceAll;
  }

  async function insertText(ed, text, replaceAll) {
    ed.focus();
    if (ed.tagName === "TEXTAREA" || ed.tagName === "INPUT") {
      const proto = ed.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
      if (replaceAll) {
        setter.call(ed, text);
        ed.setSelectionRange(text.length, text.length);
      } else {
        const s = ed.selectionStart ?? ed.value.length, e = ed.selectionEnd ?? ed.value.length;
        setter.call(ed, ed.value.slice(0, s) + text + ed.value.slice(e));
        ed.setSelectionRange(s + text.length, s + text.length);
      }
      ed.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    }
    return insertRich(ed, text, replaceAll);
  }

  // Right-click > Redact / Always hide on text selected in the message box.
  // The whole selection becomes one placeholder: typed (like [NAME_1]) when
  // it is exactly one detected item, otherwise [CUSTOM_n].
  function selectionIn(ed) {
    if (ed.tagName === "TEXTAREA" || ed.tagName === "INPUT") {
      const a = ed.selectionStart, b = ed.selectionEnd;
      return a != null && b > a ? ed.value.slice(a, b) : "";
    }
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return "";
    const r = sel.getRangeAt(0);
    return ed.contains(r.commonAncestorContainer) ? sel.toString() : "";
  }

  async function redactSelection(always) {
    if (!on()) { toast("PromptScrub is paused on this site."); return; }
    const ed = editorOf(document.activeElement) || activeEditor();
    const text = ed ? selectionIn(ed) : "";
    const core = text.trim();
    if (!ed || core.length < 2) { toast("Select some text in the message box first."); return; }
    if (always) {
      const list = settings.customHide || [];
      if (!list.some((w) => w.toLowerCase() === core.toLowerCase()) && core.length <= 80) {
        settings.customHide = list.concat(core);
        safe(() => chrome.storage.sync.set({ customHide: settings.customHide }));
      }
    }
    const f = PS.findAll(core, opts());
    const whole = !always && f.length === 1 && f[0].start === 0 && f[0].end === core.length;
    const token = whole ? PS.redact(core, opts({ mapping })).text : PS.redact(core, { types: [], terms: [core], mapping }).text;
    if (!/^\[[A-Z_]+_\d+\]$/.test(token)) { toast("Could not hide that selection."); return; }
    const lead = text.match(/^\s*/)[0], trail = text.match(/\s*$/)[0];
    const before = readEditor(ed);
    const ok = await insertText(ed, lead + token + trail, false);
    if (!ok) { toast("Could not edit this box automatically."); return; }
    bumpStats(1);
    refreshBadge();
    toast(always ? `Hidden as ${token}. It will be hidden every time.` : `Hidden as ${token}.`, async () => {
      await insertText(ed, before, true);
      refreshBadge();
      toast("Restored your original text.");
    });
  }

  // Small Redact bar next to text selected in the message box (double-click
  // or drag). It sits below the selection so it does not cover the site's
  // own formatting toolbar, and never changes the site's elements.
  let selTimer = null, selShown = false;
  function hideSelBar() {
    if (!selShown || !shadow) return;
    shadow.querySelector(".selbar").classList.remove("show");
    if (badge) badge.classList.remove("sel-hide");
    selShown = false;
    host.removeAttribute("data-selbar");
  }
  function updateSelBar(mouse) {
    clearTimeout(selTimer);
    selTimer = setTimeout(() => {
      const ed = editorOf(document.activeElement);
      if (!on() || settings.inlineBar === false || !ed) { hideSelBar(); return; }
      const text = selectionIn(ed).trim();
      if (text.length < 2 || text.length > 500 || PLACEHOLDER.test(text) && /^\[[A-Z_]+_\d+\]$/.test(text)) { hideSelBar(); return; }
      let rect = null;
      if (ed.tagName !== "TEXTAREA" && ed.tagName !== "INPUT") {
        const sel = window.getSelection();
        const rects = sel.rangeCount ? [...sel.getRangeAt(0).getClientRects()].filter((r) => r.width > 0) : [];
        if (rects.length) rect = rects[rects.length - 1];
      }
      if (!rect && mouse) rect = { left: mouse.x - 40, right: mouse.x + 40, top: mouse.y - 10, bottom: mouse.y + 10 };
      if (!rect) { const r = ed.getBoundingClientRect(); rect = { left: r.left + 16, right: r.left + 96, top: r.top, bottom: r.top + 24 }; }
      ensureUI();
      const bar = shadow.querySelector(".selbar");
      bar.classList.add("show");
      const w = bar.offsetWidth, h = bar.offsetHeight;
      let top = rect.bottom + 8;
      if (top + h > window.innerHeight - 8) top = rect.top - h - 8;
      bar.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, (rect.left + rect.right) / 2 - w / 2)) + "px";
      bar.style.top = Math.max(8, top) + "px";
      // While text is selected, hide the bar above the box so it never
      // covers the site's own formatting toolbar.
      if (badge) badge.classList.add("sel-hide");
      selShown = true;
      host.setAttribute("data-selbar", "");   // state flag only, used by tests
    }, 160);
  }
  let lastMouse = null;
  document.addEventListener("mouseup", (e) => { lastMouse = { x: e.clientX, y: e.clientY }; updateSelBar(lastMouse); }, true);
  document.addEventListener("selectionchange", () => updateSelBar(lastMouse));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") hideSelBar(); }, true);
  window.addEventListener("scroll", hideSelBar, true);

  // ---------------------------------------------------------------- UI --
  // The UI lives in a closed shadow root so the AI site can neither style it
  // nor read what it shows. It follows the page's light or dark theme.
  let host, shadow, panel, badge, badgeEditor;

  const CSS = `
    :host { all: initial; }
    .root {
      --bg: #ffffff; --fg: #0d0d0d; --muted: #6b7280; --border: #e5e7eb; --divider: #f0f1f3;
      --chip: #f3f4f6; --secondary: #f3f4f6; --secondary-hover: #e5e7eb;
      --primary: #10a37f; --primary-hover: #0e8f70; --on-primary: #ffffff;
      --ok-bg: #e7f6f1; --ok-fg: #0e8f70; --warn-bg: #fdecec; --warn-fg: #d4342c;
      --shadow: 0 1px 2px rgba(0,0,0,.06), 0 8px 28px rgba(0,0,0,.12);
      font-family: ui-sans-serif, -apple-system, system-ui, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      font-size: 14px; line-height: 20px; color: var(--fg); -webkit-font-smoothing: antialiased;
    }
    .root.dark {
      --bg: #212121; --fg: #ececec; --muted: #a3a3a3; --border: #383838; --divider: #2e2e2e;
      --chip: #2f2f2f; --secondary: #2f2f2f; --secondary-hover: #3a3a3a;
      --primary: #10a37f; --primary-hover: #13b98f; --on-primary: #ffffff;
      --ok-bg: rgba(16,163,127,.16); --ok-fg: #34d3a6; --warn-bg: rgba(239,68,68,.16); --warn-fg: #f87171;
      --shadow: 0 1px 2px rgba(0,0,0,.3), 0 12px 32px rgba(0,0,0,.45);
    }
    * { box-sizing: border-box; margin: 0; }
    svg { display: block; flex: none; }
    button { font: inherit; cursor: pointer; }

    .panel { position: fixed; right: 24px; bottom: 104px; width: 408px; max-width: calc(100vw - 24px);
      background: var(--bg); border: 1px solid var(--border); border-radius: 16px; box-shadow: var(--shadow);
      padding: 20px; display: none; }
    .panel.show { display: block; animation: rise .16s ease-out; }
    @keyframes rise { from { transform: translateY(8px); opacity: 0; } to { transform: none; opacity: 1; } }

    .head { display: flex; align-items: flex-start; gap: 12px; }
    .icon { width: 36px; height: 36px; border-radius: 10px; display: grid; place-items: center; background: var(--ok-bg); color: var(--ok-fg); flex: none; }
    .icon.warn { background: var(--warn-bg); color: var(--warn-fg); }
    .titles { flex: 1; min-width: 0; padding-top: 1px; }
    .title { font-size: 15px; line-height: 20px; font-weight: 600; }
    .sub { color: var(--muted); font-size: 13px; line-height: 18px; margin-top: 2px; }
    .close { width: 28px; height: 28px; border: 0; border-radius: 8px; background: transparent; color: var(--muted);
      display: grid; place-items: center; margin: -4px -6px 0 0; }
    .close:hover { background: var(--secondary); color: var(--fg); }

    .list { list-style: none; padding: 0; margin: 16px 0 0; border: 1px solid var(--border); border-radius: 12px; overflow: hidden; max-height: 196px; overflow-y: auto; }
    .item { display: flex; align-items: center; justify-content: space-between; gap: 12px; height: 40px; padding: 0 12px; }
    .item + .item { border-top: 1px solid var(--divider); }
    .label { display: flex; align-items: center; gap: 8px; font-size: 13px; min-width: 0; }
    .dot { width: 6px; height: 6px; border-radius: 50%; background: var(--ok-fg); flex: none; }
    .item.secret .dot { background: var(--warn-fg); }
    .tag { font-size: 11px; line-height: 16px; font-weight: 600; color: var(--warn-fg); background: var(--warn-bg); padding: 0 6px; border-radius: 6px; }
    .value { font: 12px/16px ui-monospace, "SF Mono", Menlo, Consolas, monospace; color: var(--muted); background: var(--chip);
      padding: 2px 8px; border-radius: 6px; max-width: 160px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

    .note { display: flex; gap: 8px; align-items: flex-start; color: var(--muted); font-size: 12px; line-height: 17px; margin-top: 12px; }
    .note svg { margin-top: 1px; }
    code { font: 11.5px ui-monospace, "SF Mono", Menlo, monospace; background: var(--chip); padding: 0 4px; border-radius: 4px; }

    /* Buttons: the main action fills the first row; the other choices sit
       side by side, the same width, underneath. Lines up the same way on
       every system font and window size. */
    .actions { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 18px; }
    .actions .btn:first-child, .actions .btn:nth-child(2):last-child { grid-column: 1 / -1; }
    .btn { height: 38px; padding: 0 14px; border-radius: 10px; border: 0; font-size: 14px; font-weight: 500;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
    .primary { background: var(--primary); color: var(--on-primary); font-weight: 600; }
    .primary:hover { background: var(--primary-hover); }
    .secondary { background: var(--secondary); color: var(--fg); }
    .secondary:hover { background: var(--secondary-hover); }
    .text { background: transparent; color: var(--fg); box-shadow: inset 0 0 0 1px var(--border); }
    .text:hover { background: var(--secondary); }
    .btn:focus-visible, .close:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }

    /* Bar above the message box: placeholder chips on the left, the
       sensitive-data pill with one-click Redact on the right. */
    .bar { position: fixed; display: none; align-items: center; gap: 8px; height: 30px; pointer-events: none; }
    .bar.show { display: flex; }
    .bar.sel-hide { visibility: hidden; }
    .bar > * { pointer-events: auto; }
    .spacer { flex: 1; pointer-events: none !important; }
    .float { display: flex; align-items: center; height: 30px; background: var(--bg); border: 1px solid var(--border);
      border-radius: 999px; box-shadow: var(--shadow); font-size: 12px; line-height: 16px; white-space: nowrap; }

    .chips { gap: 4px; padding: 0 4px 0 10px; min-width: 0; overflow: hidden; }
    .chips[hidden], .pill[hidden] { display: none; }
    .chips .lbl { display: flex; align-items: center; gap: 5px; color: var(--ok-fg); font-weight: 600; margin-right: 2px; }
    .chip { display: inline-flex; align-items: center; height: 22px; padding: 0 2px 0 8px; border-radius: 999px; background: var(--ok-bg); color: var(--ok-fg);
      font: 500 11.5px/22px ui-monospace, "SF Mono", Menlo, Consolas, monospace; cursor: default; max-width: 220px; }
    .chip .t { overflow: hidden; text-overflow: ellipsis; }
    .chip.peek { outline: 1px solid var(--ok-fg); }
    .selbar { position: fixed; display: none; align-items: center; height: 32px; padding: 0 3px; border-radius: 10px;
      background: var(--bg); border: 1px solid var(--border); box-shadow: var(--shadow); font-size: 13px; line-height: 16px; }
    .selbar.show { display: flex; }
    .selbar button { display: flex; align-items: center; gap: 6px; height: 26px; padding: 0 10px; border: 0; border-radius: 7px;
      background: transparent; color: var(--fg); font-size: 13px; font-weight: 500; white-space: nowrap; }
    .selbar button:hover { background: var(--secondary); }
    .selbar .sb-redact { color: var(--ok-fg); font-weight: 600; }
    .selbar .sb-div { width: 1px; height: 16px; background: var(--border); margin: 0 2px; }
    .marks { position: fixed; inset: 0; pointer-events: none; }
    .mark { position: fixed; border-radius: 3px; background: rgba(16,163,127,.20); box-shadow: inset 0 -1.5px 0 rgba(16,163,127,.85); pointer-events: none; }
    .tip { position: fixed; display: none; max-width: 320px; padding: 6px 10px; border-radius: 8px; background: var(--fg); color: var(--bg);
      font-size: 12px; line-height: 16px; box-shadow: var(--shadow); pointer-events: none; white-space: normal; overflow-wrap: anywhere; }
    .tip.show { display: block; }
    .tip small { display: block; opacity: .7; font-size: 10.5px; }
    .tip b { font: 600 11.5px ui-monospace, "SF Mono", Menlo, monospace; }
    .chip .x { width: 18px; height: 18px; margin-left: 2px; border: 0; border-radius: 50%; background: transparent; color: inherit; display: grid; place-items: center; opacity: .65; }
    .chip .x:hover { opacity: 1; background: var(--secondary-hover); }
    .more { color: var(--muted); padding: 0 6px; }

    .pill { padding: 0 3px 0 0; }
    .pill .count { display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 10px 0 9px; border: 0; border-radius: 999px; background: transparent;
      color: var(--warn-fg); font-weight: 600; }
    .pill .count:hover { background: var(--warn-bg); }
    .pill .redact { height: 22px; padding: 0 10px; border: 0; border-radius: 999px; background: var(--primary); color: var(--on-primary); font-size: 12px; font-weight: 600; }
    .pill .redact:hover { background: var(--primary-hover); }
    .bar button:focus-visible { outline: 2px solid var(--primary); outline-offset: 1px; }

    .toast { position: fixed; right: 24px; bottom: 104px; display: none; align-items: center; gap: 10px;
      background: var(--bg); color: var(--fg); border: 1px solid var(--border); border-radius: 12px; box-shadow: var(--shadow);
      padding: 10px 14px; font-size: 13px; }
    .toast.show { display: flex; animation: rise .16s ease-out; }
    .toast .ok { color: var(--ok-fg); }
    .toast .undo { margin-left: 4px; height: 26px; padding: 0 10px; border: 0; border-radius: 8px; background: var(--secondary); color: var(--fg); font-size: 13px; font-weight: 600; }
    .toast .undo:hover { background: var(--secondary-hover); }
  `;

  // Lucide icons (ISC license), drawn as SVG.
  const PATHS = {
    shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>',
    check: '<path d="m9 12 2 2 4-4"/>',
    alert: '<path d="M12 8v4"/><path d="M12 16h.01"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    lock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  };
  const icon = (names, size, width = 2) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${names.map((n) => PATHS[n]).join("")}</svg>`;

  // Match the site's theme: read the page background, fall back to the OS setting.
  function isDark() {
    for (const el of [document.body, document.documentElement]) {
      if (!el) continue;
      const m = getComputedStyle(el).backgroundColor.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/);
      if (m && (m[4] === undefined || +m[4] > 0.5)) return (0.2126 * m[1] + 0.7152 * m[2] + 0.0722 * m[3]) < 128;
    }
    const cls = document.documentElement.className + " " + (document.body ? document.body.className : "");
    if (/\bdark\b/.test(cls)) return true;
    if (/\blight\b/.test(cls)) return false;
    return window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches;
  }

  function ensureUI() {
    if (!host) {
      host = document.createElement("div");
      host.id = "promptscrub-host";
      host.style.cssText = "all: initial; position: fixed; z-index: 2147483647; inset: auto 0 0 auto;";
      shadow = host.attachShadow({ mode: "closed" });
      shadow.innerHTML = `<style>${CSS}</style><div class="root">
        <div class="panel" role="dialog" aria-modal="false" aria-label="PromptScrub"></div>
        <div class="bar" role="toolbar" aria-label="PromptScrub">
          <div class="float chips" hidden></div><div class="spacer"></div>
          <div class="float pill" hidden>
            <button class="count" type="button" title="Review what was found"></button>
            <button class="redact" type="button" title="Replace every item with a placeholder">Redact</button>
          </div>
        </div>
        <div class="toast" role="status"></div><div class="tip" role="tooltip"></div>
        <div class="selbar" role="toolbar" aria-label="PromptScrub selection">
          <button class="sb-redact" type="button" title="Replace the selection with a placeholder">${icon(["shield"], 14)}Redact</button>
          <span class="sb-div"></span>
          <button class="sb-always" type="button" title="Hide this text now and every time">Always hide</button>
        </div></div><div class="marks" aria-hidden="true"></div>`;
      document.documentElement.appendChild(host);
      panel = shadow.querySelector(".panel");
      const selbar = shadow.querySelector(".selbar");
      selbar.addEventListener("mousedown", (e) => e.preventDefault());   // keep the selection
      selbar.querySelector(".sb-redact").addEventListener("click", () => { hideSelBar(); redactSelection(false); });
      selbar.querySelector(".sb-always").addEventListener("click", () => { hideSelBar(); redactSelection(true); });
      badge = shadow.querySelector(".bar");
      // Keep the cursor in the message box when the bar is clicked.
      badge.addEventListener("mousedown", (e) => { if (e.target.closest("button")) e.preventDefault(); });
      badge.querySelector(".count").addEventListener("click", () => { if (badgeEditor) showReview(badgeEditor, "badge"); });
      badge.querySelector(".redact").addEventListener("click", () => { if (badgeEditor) redactBox(badgeEditor); });
      const chips = badge.querySelector(".chips");
      chips.addEventListener("mouseover", (e) => peek(e.target.closest(".chip"), true));
      chips.addEventListener("mouseout", (e) => peek(e.target.closest(".chip"), false));
      chips.addEventListener("click", (e) => {
        const x = e.target.closest(".x");
        if (x && badgeEditor) unhide(badgeEditor, x.parentElement.dataset.token);
      });
    }
    shadow.querySelector(".root").classList.toggle("dark", !!isDark());
  }

  function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

  function mask(v) {
    const s = v.replace(/\s+/g, " ");
    if (s.length <= 6) return s[0] + "•".repeat(Math.max(1, s.length - 1));
    return s.slice(0, 3) + "•".repeat(Math.min(8, s.length - 5)) + s.slice(-2);
  }

  function card(findings, subtitle, note) {
    const danger = findings.some((f) => f.secret);
    const n = findings.length;
    const items = findings.map((f) => `<li class="item ${f.secret ? "secret" : ""}">
        <span class="label"><span class="dot"></span>${esc(f.label)}${f.secret ? '<span class="tag">Secret</span>' : ""}</span>
        <span class="value">${esc(mask(f.value))}</span></li>`).join("");
    return `<div class="head">
        <div class="icon ${danger ? "warn" : ""}">${icon(["shield", danger ? "alert" : "check"], 20)}</div>
        <div class="titles"><div class="title">${n} sensitive item${n === 1 ? "" : "s"} found</div><div class="sub">${esc(subtitle)}</div></div>
        <button class="close" aria-label="Close" data-close>${icon(["x"], 16)}</button>
      </div>
      <ul class="list">${items}</ul>
      ${note ? `<div class="note">${icon(["lock"], 14)}<span>${note}</span></div>` : ""}`;
  }

  // buttons: [label, "primary" | "secondary" | "text", handler]; the first is the default action.
  let review = null;     // { ed, reason, resend, sig } while a review panel is open
  let panelCancel = null; // runs when the panel is dismissed without choosing (close or Escape)
  function showPanel(html, buttons, onClose, keepFocus) {
    ensureUI();
    panelCancel = onClose || null;
    panel.innerHTML = html + '<div class="actions"></div>';
    const row = panel.querySelector(".actions");
    for (const [label, kind, fn] of buttons) {
      const b = document.createElement("button");
      b.className = "btn " + kind;
      b.textContent = label;
      b.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); hidePanel(); fn(); });
      row.appendChild(b);
    }
    const close = panel.querySelector("[data-close]");
    if (close) close.addEventListener("click", (e) => { e.preventDefault(); hidePanel(); if (onClose) onClose(); });
    panel.classList.add("show");
    placePanel();
    host.setAttribute("data-panel", "");   // state flag only (no content), used by tests
    const first = row.querySelector("button");
    if (first && !keepFocus) first.focus();
  }

  // Show the panel next to the message box (above it, or below when the box
  // is near the top of the window); fall back to the bottom-right corner.
  function placePanel() {
    const ed = activeEditor();
    const r = ed && document.contains(ed) ? ed.getBoundingClientRect() : null;
    panel.style.left = panel.style.top = panel.style.right = panel.style.bottom = "";
    if (!r || !r.width || r.bottom < 0 || r.top > window.innerHeight) return;
    const w = panel.offsetWidth, h = panel.offsetHeight;
    const left = Math.max(12, Math.min(window.innerWidth - w - 12, r.right - w));
    let top = r.top - h - 48;                       // above the box and its bar
    if (top < 12) top = Math.min(window.innerHeight - h - 12, r.bottom + 12);
    panel.style.left = left + "px";
    panel.style.top = Math.max(12, top) + "px";
    panel.style.right = panel.style.bottom = "auto";
  }

  function hidePanel() { review = null; panelCancel = null; if (panel) { panel.classList.remove("show"); host.removeAttribute("data-panel"); } }

  // undo: optional function; shows an Undo button for 5 seconds.
  function toast(msg, undo) {
    ensureUI();
    const t = shadow.querySelector(".toast");
    t.innerHTML = `<span class="ok">${icon(["shield", "check"], 16)}</span><span>${esc(msg)}</span>` +
      (undo ? '<button class="undo" type="button">Undo</button>' : "");
    if (undo) {
      const b = t.querySelector(".undo");
      b.addEventListener("mousedown", (e) => e.preventDefault());
      b.addEventListener("click", () => { t.classList.remove("show"); host.removeAttribute("data-undo"); undo(); });
    }
    host.toggleAttribute("data-undo", !!undo);   // state flag only, used by tests
    t.classList.add("show");
    clearTimeout(t._h);
    const hide = () => { t.classList.remove("show"); host.removeAttribute("data-undo"); };
    t._h = setTimeout(function wait() { if (t.matches(":hover")) t._h = setTimeout(wait, 800); else hide(); }, undo ? 8000 : 2600);
  }

  // Replace the whole box with redacted text, with Undo.
  async function applyRedaction(ed, r, msg) {
    const before = readEditor(ed);
    const ok = await insertText(ed, withNote(r.text, null), true);
    bumpStats(r.findings.length);
    refreshBadge();
    if (!ok) { toast("Could not edit this box automatically. Please remove the highlighted items."); return; }
    toast(msg, async () => {
      await insertText(ed, before, true);
      refreshBadge();
      toast("Restored your original text.");
    });
  }

  const NOTE = "Items become placeholders like <code>[NAME_1]</code>. Replies show the real values on your screen only.";

  // ------------------------------------------------------------- guards --
  document.addEventListener("paste", (e) => {
    if (!on() || settings.pasteMode === "off" || e.__promptScrub) return;
    const ed = editorOf(e.target);
    if (!ed) return;
    const text = e.clipboardData && e.clipboardData.getData("text/plain");
    if (!text) return;
    const r = PS.redact(text, opts({ mapping: cloneMapping() }));
    if (!r.findings.length) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const pasteRedacted = async () => {
      const final = PS.redact(text, opts({ mapping }));
      await insertText(ed, withNote(final.text, ed), false);
      bumpStats(final.findings.length);
      refreshBadge();
    };
    if (settings.pasteMode === "auto") {
      pasteRedacted();
      toast(`PromptScrub redacted ${r.findings.length} item${r.findings.length === 1 ? "" : "s"} from your paste.`);
      return;
    }
    showPanel(card(r.findings, "In the text you are pasting", NOTE), [
      ["Paste redacted", "primary", pasteRedacted],
      ["Paste original", "secondary", () => { insertText(ed, text, false); refreshBadge(); }],
      ["Cancel", "text", () => ed.focus()],
    ], () => ed.focus());
  }, true);

  function cloneMapping() { return JSON.parse(JSON.stringify(mapping)); }

  function findingsIn(ed) {
    const text = readEditor(ed);
    return { text, findings: PS.findAll(text, opts()) };
  }

  const sigOf = (findings) => findings.map((f) => f.type + ":" + f.value).join("|");

  function showReview(ed, reason, resend, keepFocus) {
    const { findings } = findingsIn(ed);
    if (!findings.length) { hidePanel(); return; }
    // Actions read the box again when clicked, so later edits are respected.
    const redactNow = async () => {
      const r = PS.redact(readEditor(ed), opts({ mapping }));
      if (!r.findings.length) return;
      await applyRedaction(ed, r, "Redacted. Review your message, then send.");
    };
    const buttons = [["Redact now", "primary", redactNow]];
    if (reason === "send") buttons.push(["Send anyway", "secondary", () => { allowOnceText = readEditor(ed); if (resend) resend(); }]);
    buttons.push(["Cancel", "text", () => ed.focus()]);
    showPanel(card(findings, reason === "send" ? "In the message you are about to send" : "In this message", NOTE), buttons, () => ed.focus(), keepFocus);
    review = { ed, reason, resend, sig: sigOf(findings) };
  }

  function guardSend(e, ed, resend) {
    if (!on() || !settings.sendGuard || !ed) return false;
    const { text, findings } = findingsIn(ed);
    if (!findings.length) return false;
    if (allowOnceText !== null && allowOnceText === text) { allowOnceText = null; return false; }
    e.preventDefault();
    e.stopImmediatePropagation();
    showReview(ed, "send", resend);
    return true;
  }

  // Enter to send (Shift+Enter is a new line in every supported site).
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.shiftKey || e.isComposing || e.altKey) return;
    const ed = editorOf(e.target);
    if (!ed) return;
    guardSend(e, ed, () => {
      ed.focus();
      ed.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true }));
    });
  }, true);

  // Clicking the send button.
  const SEND_SELECTOR = [
    'button[data-testid="send-button"]', 'button[aria-label*="Send" i]', 'button[aria-label*="Submit" i]',
    'button[type="submit"]', 'button.send-button', '[data-testid="composer-send-button"]',
  ].join(",");
  function activeEditor() {
    const a = editorOf(document.activeElement);
    if (a) return a;
    return document.querySelector('#prompt-textarea, div.ProseMirror[contenteditable="true"], rich-textarea [contenteditable="true"], textarea');
  }
  document.addEventListener("click", (e) => {
    const btn = e.target.closest && e.target.closest(SEND_SELECTOR);
    if (!btn || (host && host.contains(btn))) return;
    guardSend(e, activeEditor(), () => btn.click());
  }, true);

  // --------------------------------------------------------------- badge --
  // Re-checks the box after every change (typing, cut, delete, undo, paste
  // by the site) and keeps the badge and any open review panel in step.
  let badgeTimer, watched, watcher;
  function watch(ed) {
    if (!ed || ed === watched) return;
    if (watcher) watcher.disconnect();
    watched = ed;
    watcher = new MutationObserver(refreshBadge);
    if (!("value" in ed)) watcher.observe(ed, { childList: true, subtree: true, characterData: true });
  }

  // Tell the toolbar icon two numbers (no text): items in the box now, and
  // values hidden in this chat so far.
  let lastReport = "";
  function report(live) {
    const hidden = Object.keys(mapping.byToken).length;
    const paused = sitePaused();
    const key = live + "/" + hidden + "/" + paused;
    if (key === lastReport) return;
    lastReport = key;
    safe(() => chrome.runtime.sendMessage({ type: "promptscrub:state", live, hidden, paused }).catch(() => {}));
  }

  // Placeholders from this tab's table that are in the box right now.
  function tokensIn(text) {
    const seen = [];
    for (const m of text.matchAll(/\[[A-Z_]+_\d+\]/g)) if (m[0] in mapping.byToken && !seen.includes(m[0])) seen.push(m[0]);
    return seen;
  }

  // Hover a chip: a small tooltip shows the real value. It lives in the
  // closed shadow root, so the site cannot read it.
  function peek(chip, on) {
    const tip = shadow.querySelector(".tip");
    shadow.querySelectorAll(".chip.peek").forEach((c) => c.classList.remove("peek"));
    if (!chip || !on) { tip.classList.remove("show"); return; }
    const token = chip.dataset.token;
    const type = token.slice(1, token.lastIndexOf("_"));
    tip.innerHTML = `<small>${esc(PS.LABELS[type] || "Hidden value")}</small>${esc(mapping.byToken[token] || token)}`;
    chip.classList.add("peek");
    tip.classList.add("show");
    const r = chip.getBoundingClientRect();
    tip.style.left = Math.max(8, Math.min(window.innerWidth - tip.offsetWidth - 8, r.left)) + "px";
    tip.style.top = Math.max(4, r.top - tip.offsetHeight - 6) + "px";
  }

  const MAX_CHIPS = 5;
  function renderChips(el, tokens, width) {
    if (!tokens.length || settings.inlineBar === false) { el.hidden = true; peek(null); return; }
    const key = tokens.join("|") + "#" + Math.round(width);
    if (el._key === key && !el.hidden) return;   // unchanged: keep hover state
    el._key = key;
    const shown = tokens.slice(0, MAX_CHIPS);
    el.innerHTML = `<span class="lbl">${icon(["shield", "check"], 14)}Protected ${tokens.length}</span>` +
      shown.map((t) => `<span class="chip" data-token="${esc(t)}" title="Hover to preview. × shows the real value in your message."><span class="t">${esc(t)}</span><button class="x" type="button" aria-label="Show ${esc(t)} in the message">${icon(["x"], 11, 2.5)}</button></span>`).join("") +
      (tokens.length > MAX_CHIPS ? `<span class="more">+${tokens.length - MAX_CHIPS}</span>` : "");
    el.style.maxWidth = Math.max(160, width) + "px";
    el.hidden = false;
  }

  // One click: replace everything found in the box.
  async function redactBox(ed) {
    const r = PS.redact(readEditor(ed), opts({ mapping }));
    if (!r.findings.length) return;
    hidePanel();
    await applyRedaction(ed, r, `Redacted ${r.findings.length} item${r.findings.length === 1 ? "" : "s"}. Safe to send.`);
  }

  // × on a chip: put that one real value back and stop flagging it here.
  async function unhide(ed, token) {
    const value = mapping.byToken[token];
    if (!value) return;
    const type = token.slice(1, token.lastIndexOf("_"));
    allowed.add(type + ":" + value);
    const text = readEditor(ed);
    if (!text.includes(token)) return;
    await insertText(ed, text.split(token).join(value), true);
    refreshBadge();
    toast(`Showing the real ${(PS.LABELS[type] || "value").toLowerCase()} in this message.`);
  }

  function refreshBadge() {
    clearTimeout(badgeTimer);
    badgeTimer = setTimeout(() => {
      const ed = editorOf(document.activeElement) || badgeEditor;
      ensureUI();
      const live = on() && ed && document.contains(ed);
      const text = live ? readEditor(ed) : "";
      const findings = live ? findingsIn(ed).findings : [];
      if (review && (review.ed === ed || !document.contains(review.ed))) {
        if (!findings.length) hidePanel();
        else if (sigOf(findings) !== review.sig) showReview(review.ed, review.reason, review.resend, true);
      }
      const tokens = live ? tokensIn(text) : [];
      report(findings.length);
      host.toggleAttribute("data-badge", findings.length > 0);
      host.toggleAttribute("data-chips", tokens.length > 0 && settings.inlineBar !== false);
      if (!findings.length && !(tokens.length && settings.inlineBar !== false)) { badge.classList.remove("show"); peek(null); return; }
      badgeEditor = ed;
      watch(ed);
      const rect = ed.getBoundingClientRect();
      const pill = badge.querySelector(".pill");
      if (findings.length) {
        pill.querySelector(".count").innerHTML = `${icon(["shield", "alert"], 14)}<span>${findings.length} sensitive</span>`;
        pill.querySelector(".redact").hidden = settings.inlineBar === false;
        pill.hidden = false;
      } else pill.hidden = true;
      const width = Math.min(window.innerWidth - 16, Math.max(rect.width, 280));
      const left = Math.max(8, Math.min(window.innerWidth - width - 8, rect.left));
      badge.style.left = left + "px";
      badge.style.width = width + "px";
      badge.style.top = Math.max(8, rect.top - 38) + "px";
      renderChips(badge.querySelector(".chips"), tokens, width - (findings.length ? 190 : 0));
      badge.classList.add("show");
    }, 150);
  }
  for (const ev of ["input", "cut", "keyup", "compositionend", "drop"]) {
    document.addEventListener(ev, (e) => {
      const ed = editorOf(e.target);
      if (ed) { badgeEditor = ed; watch(ed); refreshBadge(); }
    }, true);
  }
  document.addEventListener("focusin", (e) => { const ed = editorOf(e.target); if (ed) { watch(ed); refreshBadge(); } }, true);
  window.addEventListener("resize", refreshBadge);
  window.addEventListener("scroll", refreshBadge, true);
  setInterval(() => { if (badge && badge.classList.contains("show") && !badge.matches(":hover")) refreshBadge(); }, 1500);

  // -------------------------------------------------------- file guard --
  // Checks files before the AI site receives them, from the file picker or
  // drag and drop. Text files and Word documents are read on this computer;
  // if they hold sensitive data, PromptScrub offers a cleaned copy instead.
  // PDFs are cleaned on the "Clean a file" page.
  const FILES = globalThis.PromptScrubFiles;
  const checkable = (f) => !!(FILES && FILES.kindOf(f));

  // PDF.js (bundled, Apache-2.0) is loaded from the extension only when a
  // PDF is added. It runs in this tab without a separate worker.
  let pdfLib = null;
  function loadPdf() {
    if (!pdfLib) pdfLib = (async () => {
      const base = chrome.runtime.getURL("vendor/pdfjs/");
      if (!globalThis.pdfjsWorker) globalThis.pdfjsWorker = await import(base + "pdf.worker.min.mjs");
      const lib = await import(base + "pdf.min.mjs");
      lib.GlobalWorkerOptions.workerSrc = base + "pdf.worker.min.mjs";
      return lib;
    })().catch((e) => { pdfLib = null; throw e; });
    return pdfLib;
  }
  const pdfReader = async (buf) => FILES.pdfTextWith(await loadPdf(), buf);

  async function scanFiles(list) {
    const out = [];
    for (const file of list) {
      if (!checkable(file)) { out.push({ file }); continue; }
      try {
        const r = await FILES.readFile(file, pdfReader);
        out.push({ file, r, found: PS.findAll(r.text, opts()) });
      } catch (_) { out.push({ file }); }
    }
    return out;
  }

  function cleanedFiles(results) {
    return results.map((x) => {
      if (!x.found || !x.found.length) return x.file;
      const red = PS.redact(x.r.text, opts({ mapping }));
      bumpStats(red.findings.length);
      return new File([red.text], x.r.outName, { type: x.r.outType || "text/plain", lastModified: Date.now() });
    });
  }

  function fileCard(results) {
    const hits = results.filter((x) => x.found && x.found.length);
    const total = hits.reduce((n, x) => n + x.found.length, 0);
    const danger = hits.some((x) => x.found.some((f) => f.secret));
    const items = hits.map((x) => {
      const secret = x.found.some((f) => f.secret);
      return `<li class="item ${secret ? "secret" : ""}"><span class="label"><span class="dot"></span>${esc(x.file.name)}${secret ? '<span class="tag">Secret</span>' : ""}</span>
        <span class="value">${x.found.length} item${x.found.length === 1 ? "" : "s"}</span></li>`;
    }).join("");
    const word = hits.some((x) => x.r.kind === "docx" || x.r.kind === "pdf");
    return `<div class="head">
        <div class="icon ${danger ? "warn" : ""}">${icon(["shield", danger ? "alert" : "check"], 20)}</div>
        <div class="titles"><div class="title">${total} sensitive item${total === 1 ? "" : "s"} found</div><div class="sub">In the file${hits.length === 1 ? "" : "s"} you are adding</div></div>
        <button class="close" aria-label="Close" data-close>${icon(["x"], 16)}</button>
      </div>
      <ul class="list">${items}</ul>
      <div class="note">${icon(["lock"], 14)}<span>A cleaned copy uses placeholders like <code>[NAME_1]</code>.${word ? " PDF and Word files are sent as a cleaned text file." : ""}</span></div>`;
  }



  // Decide what to hand the site: the original files, a cleaned copy, or nothing.
  async function decide(list) {
    const slow = setTimeout(() => toast("PromptScrub is checking your file…"), 400);
    const results = await scanFiles(list);
    clearTimeout(slow);
    if (!results.some((x) => x.found && x.found.length)) return { files: null };
    return new Promise((resolve) => {
      review = null;
      showPanel(fileCard(results), [
        ["Upload cleaned copy", "primary", () => { resolve({ files: cleanedFiles(results) }); toast("Added a cleaned copy of your file."); }],
        ["Upload original", "secondary", () => resolve({ files: null })],
        ["Cancel", "text", () => resolve({ cancel: true })],
      ], () => resolve({ cancel: true }));
    });
  }

  // File picker. The site may listen for "input" or "change"; both are held
  // until the check is done, then sent again with the chosen files.
  const pendingInputs = new WeakSet();
  async function onFileInput(e) {
    const input = e.target;
    if (e.__promptScrub || !on() || settings.fileGuard === false) return;
    if (!input || input.tagName !== "INPUT" || input.type !== "file" || !input.files || !input.files.length) return;
    const list = Array.from(input.files);
    if (!list.some(checkable)) return;
    e.stopImmediatePropagation();
    if (pendingInputs.has(input)) return;
    pendingInputs.add(input);
    const d = await decide(list);
    pendingInputs.delete(input);
    if (d.cancel) { input.value = ""; return; }
    if (d.files) { const dt = new DataTransfer(); d.files.forEach((f) => dt.items.add(f)); input.files = dt.files; }
    for (const type of ["input", "change"]) {
      const ev = new Event(type, { bubbles: true });
      ev.__promptScrub = true;
      input.dispatchEvent(ev);
    }
  }
  window.addEventListener("input", onFileInput, true);
  window.addEventListener("change", onFileInput, true);

  // Drag and drop onto the chat.
  window.addEventListener("drop", async (e) => {
    if (e.__promptScrub || !on() || settings.fileGuard === false) return;
    const dt = e.dataTransfer;
    if (!dt || !dt.files || !dt.files.length || (host && host.contains(e.target))) return;
    const list = Array.from(dt.files);
    if (!list.some(checkable)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const target = e.target;
    const init = { bubbles: true, cancelable: true, composed: true, clientX: e.clientX, clientY: e.clientY, screenX: e.screenX, screenY: e.screenY };
    const d = await decide(list);
    if (d.cancel) return;
    const out = new DataTransfer();
    (d.files || list).forEach((f) => out.items.add(f));
    const ev = new DragEvent("drop", Object.assign(init, { dataTransfer: out }));
    ev.__promptScrub = true;
    (document.contains(target) ? target : document.body).dispatchEvent(ev);
  }, true);

  // ------------------------------------------------------------- restore --
  // Swap placeholders back to real values in the page (outside the input
  // box), by changing text in place so the site's own rendering is untouched.
  const TOKEN_RE = /\[(?:[A-Z_]+)_\d+\]/;
  // Restored values get a soft green mark, drawn in PromptScrub's own
  // shadow root over the text (the site's elements are not changed), so it
  // is always clear that PromptScrub shows them on this screen and the AI
  // got placeholders. Marks follow scrolling and are hidden where other
  // page content covers the text.
  const marks = new Map();   // Range -> placeholder the AI received
  let drawn = [];            // marks on screen now: { l, t, r, b, token }
  let legendShown = false, drawQueued = false;
  function drawMarks() {
    if (drawQueued) return;
    drawQueued = true;
    requestAnimationFrame(() => {
      drawQueued = false;
      if (!marks.size && !shadow) return;
      ensureUI();
      const layer = shadow.querySelector(".marks");
      const frag = document.createDocumentFragment();
      let n = 0;
      drawn = [];
      for (const [r, token] of marks) {
        if (!r.startContainer.isConnected) { marks.delete(r); continue; }
        if (!settings.restore) continue;
        const owner = r.startContainer.parentElement;
        for (const b of r.getClientRects()) {
          if (n > 400 || b.width < 1 || b.bottom < 0 || b.top > innerHeight || b.right < 0 || b.left > innerWidth) continue;
          const hit = document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, b.left + b.width / 2)), Math.min(innerHeight - 1, Math.max(0, b.top + b.height / 2)));
          if (!hit || !(owner.contains(hit) || hit.contains(owner))) continue;   // covered by something else
          const d = document.createElement("div");
          d.className = "mark";
          d.style.cssText = `left:${b.left - 1}px;top:${b.top}px;width:${b.width + 2}px;height:${b.height}px`;
          frag.appendChild(d); n++;
          drawn.push({ l: b.left - 1, t: b.top, r: b.right + 1, b: b.bottom, token });
        }
      }
      layer.replaceChildren(frag);
      host.toggleAttribute("data-marks", n > 0);   // state flag only, used by tests
    });
  }
  // Hover a marked value: a tooltip says what the AI actually received.
  // The marks never block clicks or text selection; this only reads the
  // mouse position.
  let hoverQueued = false, markTip = false;
  document.addEventListener("mousemove", (e) => {
    if (!drawn.length && !markTip) return;
    if (hoverQueued) return;
    hoverQueued = true;
    const x = e.clientX, y = e.clientY;
    requestAnimationFrame(() => {
      hoverQueued = false;
      const m = drawn.find((d) => x >= d.l && x <= d.r && y >= d.t && y <= d.b);
      const tip = shadow && shadow.querySelector(".tip");
      if (!tip) return;
      if (!m) { if (markTip) { tip.classList.remove("show"); markTip = false; host.removeAttribute("data-marktip"); } return; }
      const type = m.token.slice(1, m.token.lastIndexOf("_"));
      tip.innerHTML = `<small>PromptScrub · shown on your screen only</small>The AI received <b>${esc(m.token)}</b>, not this ${esc((PS.LABELS[type] || "value").toLowerCase())}.`;
      tip.classList.add("show");
      markTip = true;
      host.setAttribute("data-marktip", "");   // state flag only, used by tests
      tip.style.left = Math.max(8, Math.min(window.innerWidth - tip.offsetWidth - 8, m.l)) + "px";
      tip.style.top = (m.t - tip.offsetHeight - 6 < 4 ? m.b + 6 : m.t - tip.offsetHeight - 6) + "px";
    });
  }, { passive: true });
  window.addEventListener("scroll", drawMarks, true);
  window.addEventListener("resize", drawMarks);
  setInterval(() => { if (marks.size) drawMarks(); }, 1000);

  function restoreNode(node) {
    if (!settings.restore || !Object.keys(mapping.byToken).length || !node) return;
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        if (!TOKEN_RE.test(n.nodeValue)) return NodeFilter.FILTER_REJECT;
        const p = n.parentElement;
        if (!p || editorOf(p) || p.closest("#promptscrub-host, script, style, textarea")) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    let restored = 0;
    for (const n of nodes) {
      const spans = [];
      let out = "", last = 0;
      const src = n.nodeValue;
      for (const m of src.matchAll(/\[[A-Z_]+_\d+\]/g)) {
        if (!(m[0] in mapping.byToken)) continue;
        out += src.slice(last, m.index);
        const v = mapping.byToken[m[0]];
        spans.push([out.length, out.length + v.length, m[0]]);
        out += v;
        last = m.index + m[0].length;
      }
      if (!spans.length) continue;
      n.nodeValue = out + src.slice(last);
      restored += spans.length;
      for (const [a, b, token] of spans) { const r = new Range(); r.setStart(n, a); r.setEnd(n, b); marks.set(r, token); }
    }
    if (restored) {
      drawMarks();
      if (!legendShown) {
        legendShown = true;
        toast("Green-marked values are shown by PromptScrub on your screen only. The AI received placeholders. Hover one to see which.");
      }
    }
  }
  let pending = false;
  new MutationObserver(() => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; restoreNode(document.body); });
  }).observe(document.documentElement, { childList: true, subtree: true, characterData: true });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !panel || !panel.classList.contains("show")) return;
    const cancel = panelCancel;
    hidePanel();
    if (cancel) cancel();
  });

  // ----------------------------------------------------------- shortcut --
  // Alt+Shift+S (set in chrome://extensions/shortcuts) arrives from the
  // background script and redacts the box you are typing in.
  async function scrubActiveBox() {
    const ed = activeEditor();
    if (!ed) { toast("Click in the message box first, then press the shortcut."); return; }
    const r = PS.redact(readEditor(ed), opts({ mapping }));
    if (!r.findings.length) { toast("No sensitive data in this message."); return; }
    await applyRedaction(ed, r, `Redacted ${r.findings.length} item${r.findings.length === 1 ? "" : "s"}.`);
  }
  safe(() => chrome.runtime.onMessage.addListener((msg, _s, reply) => {
    if (msg && msg.type === "promptscrub:host") reply({ host: location.hostname });
  }));
  safe(() => chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === "promptscrub:scrub" && on()) scrubActiveBox();
    if (msg && msg.type === "promptscrub:redact-selection") redactSelection(!!msg.always);
  }));

})();
