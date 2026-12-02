/*
 * PromptScrub content script.
 *
 * - Paste guard: when you paste text that contains personal or secret data
 *   into an AI chat box, offers to paste a redacted copy instead.
 * - Send guard: before a message is sent, warns if it still contains
 *   sensitive data and lets you redact it in one click.
 * - Live badge: shows how many sensitive items are in the box as you type.
 * - Restore: shows the original values in the AI's reply in place of the
 *   placeholders, on your screen only. The AI never sees them.
 *
 * Everything runs in this tab. The placeholder-to-value table lives only in
 * this script's memory and is gone when the tab is closed or reloaded.
 */
(() => {
  "use strict";
  if (window.__promptScrubLoaded) return;
  window.__promptScrubLoaded = true;

  const PS = globalThis.PromptScrub;
  const DEFAULTS = { enabled: true, pasteMode: "ask", sendGuard: true, restore: true, disabledTypes: [] };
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
    chrome.storage.sync.get(DEFAULTS, (s) => { if (s) settings = Object.assign({}, DEFAULTS, s); });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "sync") return;
      for (const k of Object.keys(changes)) settings[k] = changes[k].newValue;
      refreshBadge();
    });
  });

  function types() {
    return PS.TYPES.filter((t) => !(settings.disabledTypes || []).includes(t));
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

    .panel { position: fixed; right: 24px; bottom: 104px; width: 384px; max-width: calc(100vw - 48px);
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

    .actions { display: flex; flex-direction: row-reverse; align-items: center; gap: 8px; margin-top: 20px; }
    .btn { height: 36px; padding: 0 14px; border-radius: 10px; border: 0; font-size: 14px; font-weight: 500; white-space: nowrap; }
    .primary { background: var(--primary); color: var(--on-primary); }
    .primary:hover { background: var(--primary-hover); }
    .secondary { background: var(--secondary); color: var(--fg); }
    .secondary:hover { background: var(--secondary-hover); }
    .text { background: transparent; color: var(--muted); padding: 0 10px; margin-right: auto; }
    .text:hover { color: var(--fg); }
    .btn:focus-visible, .close:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }

    .badge { position: fixed; display: none; align-items: center; gap: 6px; height: 26px; padding: 0 10px 0 8px; border-radius: 999px;
      background: var(--bg); color: var(--warn-fg); border: 1px solid var(--border); box-shadow: var(--shadow);
      font-size: 12px; font-weight: 600; cursor: pointer; }
    .badge.show { display: flex; }
    .badge:hover { border-color: var(--warn-fg); }

    .toast { position: fixed; right: 24px; bottom: 104px; display: none; align-items: center; gap: 10px;
      background: var(--bg); color: var(--fg); border: 1px solid var(--border); border-radius: 12px; box-shadow: var(--shadow);
      padding: 10px 14px; font-size: 13px; }
    .toast.show { display: flex; animation: rise .16s ease-out; }
    .toast .ok { color: var(--ok-fg); }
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
        <div class="badge" role="button" tabindex="0" title="Review sensitive data in this message"></div>
        <div class="toast" role="status"></div></div>`;
      document.documentElement.appendChild(host);
      panel = shadow.querySelector(".panel");
      badge = shadow.querySelector(".badge");
      badge.addEventListener("click", () => { if (badgeEditor) showReview(badgeEditor, "badge"); });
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
  function showPanel(html, buttons, onClose, keepFocus) {
    ensureUI();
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
    host.setAttribute("data-panel", "");   // state flag only (no content), used by tests
    const first = row.querySelector("button");
    if (first && !keepFocus) first.focus();
  }

  function hidePanel() { review = null; if (panel) { panel.classList.remove("show"); host.removeAttribute("data-panel"); } }

  function toast(msg) {
    ensureUI();
    const t = shadow.querySelector(".toast");
    t.innerHTML = `<span class="ok">${icon(["shield", "check"], 16)}</span><span>${esc(msg)}</span>`;
    t.classList.add("show");
    clearTimeout(t._h);
    t._h = setTimeout(() => t.classList.remove("show"), 2600);
  }

  const NOTE = "Items become placeholders like <code>[NAME_1]</code>. Replies show the real values on your screen only.";

  // ------------------------------------------------------------- guards --
  document.addEventListener("paste", (e) => {
    if (!settings.enabled || settings.pasteMode === "off" || e.__promptScrub) return;
    const ed = editorOf(e.target);
    if (!ed) return;
    const text = e.clipboardData && e.clipboardData.getData("text/plain");
    if (!text) return;
    const r = PS.redact(text, { types: types(), mapping: cloneMapping() });
    if (!r.findings.length) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const pasteRedacted = async () => {
      const final = PS.redact(text, { types: types(), mapping });
      await insertText(ed, final.text, false);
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
    return { text, findings: PS.findAll(text, { types: types() }) };
  }

  const sigOf = (findings) => findings.map((f) => f.type + ":" + f.value).join("|");

  function showReview(ed, reason, resend, keepFocus) {
    const { findings } = findingsIn(ed);
    if (!findings.length) { hidePanel(); return; }
    // Actions read the box again when clicked, so later edits are respected.
    const redactNow = async () => {
      const r = PS.redact(readEditor(ed), { types: types(), mapping });
      if (!r.findings.length) return;
      const ok = await insertText(ed, r.text, true);
      bumpStats(r.findings.length);
      refreshBadge();
      toast(ok ? "Redacted. Review your message, then send." : "Could not edit this box automatically. Please remove the highlighted items.");
    };
    const buttons = [["Redact now", "primary", redactNow]];
    if (reason === "send") buttons.push(["Send anyway", "secondary", () => { allowOnceText = readEditor(ed); if (resend) resend(); }]);
    buttons.push(["Cancel", "text", () => ed.focus()]);
    showPanel(card(findings, reason === "send" ? "In the message you are about to send" : "In this message", NOTE), buttons, () => ed.focus(), keepFocus);
    review = { ed, reason, resend, sig: sigOf(findings) };
  }

  function guardSend(e, ed, resend) {
    if (!settings.enabled || !settings.sendGuard || !ed) return false;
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

  function refreshBadge() {
    clearTimeout(badgeTimer);
    badgeTimer = setTimeout(() => {
      const ed = editorOf(document.activeElement) || badgeEditor;
      ensureUI();
      const findings = (!settings.enabled || !ed || !document.contains(ed)) ? [] : findingsIn(ed).findings;
      if (review && (review.ed === ed || !document.contains(review.ed))) {
        if (!findings.length) hidePanel();
        else if (sigOf(findings) !== review.sig) showReview(review.ed, review.reason, review.resend, true);
      }
      host.toggleAttribute("data-badge", findings.length > 0);
      if (!findings.length) { badge.classList.remove("show"); return; }
      badgeEditor = ed;
      watch(ed);
      const rect = ed.getBoundingClientRect();
      badge.innerHTML = `${icon(["shield", "alert"], 14)}<span>${findings.length} sensitive</span>`;
      const w = badge.offsetWidth || 110;
      badge.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, rect.right - w - 12)) + "px";
      badge.style.top = Math.max(8, rect.top - 34) + "px";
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
  setInterval(() => { if (badge && badge.classList.contains("show")) refreshBadge(); }, 1500);

  // ------------------------------------------------------------- restore --
  // Swap placeholders back to real values in the page (outside the input
  // box), by changing text in place so the site's own rendering is untouched.
  const TOKEN_RE = /\[(?:[A-Z_]+)_\d+\]/;
  function restoreNode(node) {
    if (!settings.restore || !Object.keys(mapping.byToken).length) return;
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
    for (const n of nodes) {
      const next = PS.restore(n.nodeValue, mapping);
      if (next !== n.nodeValue) n.nodeValue = next;
    }
  }
  let pending = false;
  new MutationObserver(() => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; restoreNode(document.body); });
  }).observe(document.documentElement, { childList: true, subtree: true, characterData: true });

  document.addEventListener("keydown", (e) => { if (e.key === "Escape") hidePanel(); });

})();
