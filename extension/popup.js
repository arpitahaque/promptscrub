"use strict";
const DEFAULTS = { enabled: true, pasteMode: "ask", sendGuard: true, restore: true, fileGuard: true, inlineBar: true, aiNote: false, disabledTypes: [],
  customHide: [], neverFlag: [], pausedSites: [] };
const PS = globalThis.PromptScrub;
const $ = (id) => document.getElementById(id);
const save = (obj) => chrome.storage.sync.set(obj);
const SHORT = {
  API_KEY: "API keys & tokens", CONNECTION_STRING: "Database URLs", SECRET_URL: "Links with tokens",
  PRIVATE_KEY: "Private keys", PASSWORD: "Passwords", NAME: "Names", SSN: "SSNs", GOVERNMENT_ID: "IDs & passports",
  DATE_OF_BIRTH: "Dates of birth", CREDIT_CARD: "Card numbers", IBAN: "IBAN & SWIFT", CRYPTO_WALLET: "Crypto wallets",
  ACCOUNT_ID: "Record & case no.", EMAIL: "Emails", PHONE: "Phone numbers", ADDRESS: "Addresses", IP_ADDRESS: "IP & MAC addresses", PROFILE_URL: "Profile links",
};
// Quick presets. They only flip the per-type boxes; secrets are always on.
const SECRETS = ["API_KEY", "PASSWORD", "PRIVATE_KEY", "CONNECTION_STRING", "SECRET_URL"];
const PERSON = ["NAME", "SSN", "GOVERNMENT_ID", "DATE_OF_BIRTH", "EMAIL", "PHONE", "ADDRESS", "PROFILE_URL"];
const PRESETS = [
  ["Everything", null],
  ["Developer", [...SECRETS, "EMAIL", "IP_ADDRESS", "CRYPTO_WALLET", "CREDIT_CARD"]],
  ["Healthcare", [...SECRETS, ...PERSON, "ACCOUNT_ID", "CREDIT_CARD", "IBAN"]],
  ["Finance", [...SECRETS, ...PERSON, "CREDIT_CARD", "IBAN", "CRYPTO_WALLET", "ACCOUNT_ID"]],
  ["HR", [...SECRETS, ...PERSON, "IBAN", "ACCOUNT_ID"]],
];
const CHECK = '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';

chrome.storage.sync.get(DEFAULTS, (s) => {
  const setOff = (on) => {
    document.body.classList.toggle("off", !on);
    $("status").textContent = on ? "Protecting your AI chats" : "Paused";
  };
  $("enabled").checked = s.enabled;
  setOff(s.enabled);
  $("enabled").addEventListener("change", () => { save({ enabled: $("enabled").checked }); setOff($("enabled").checked); });
  $("resume").addEventListener("click", () => { $("enabled").checked = true; save({ enabled: true }); setOff(true); });

  for (const k of ["sendGuard", "fileGuard", "restore", "inlineBar", "aiNote"]) {
    $(k).checked = !!s[k];
    $(k).addEventListener("change", () => save({ [k]: $(k).checked }));
  }

  const seg = $("pasteMode");
  const setMode = (v) => seg.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.value === v)));
  setMode(s.pasteMode);
  seg.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    setMode(b.dataset.value);
    save({ pasteMode: b.dataset.value });
  });

  let disabled = new Set(s.disabledTypes || []);
  const groups = $("groups");
  const updateCount = () => {
    const on = PS.TYPES.length - [...disabled].filter((t) => PS.TYPES.includes(t)).length;
    $("detectCount").textContent = `${on} of ${PS.TYPES.length} on`;
  };
  const presetBox = $("presets");
  const syncPresets = () => {
    const on = PS.TYPES.filter((t) => !disabled.has(t));
    presetBox.querySelectorAll("button").forEach((b, i) => {
      const want = PRESETS[i][1] || PS.TYPES;
      b.setAttribute("aria-pressed", String(want.length === on.length && want.every((t) => on.includes(t))));
    });
  };
  const persist = () => { save({ disabledTypes: [...disabled] }); updateCount(); syncPresets(); };
  PRESETS.forEach(([name, list]) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "preset"; b.textContent = name;
    b.addEventListener("click", () => {
      disabled = new Set(list ? PS.TYPES.filter((t) => !list.includes(t)) : []);
      groups.querySelectorAll("input[data-type]").forEach((i) => { i.checked = !disabled.has(i.dataset.type); });
      groups.querySelectorAll(".group").forEach((g) => g._refresh && g._refresh());
      persist();
    });
    presetBox.appendChild(b);
  });

  for (const [name, types] of PS.GROUPS) {
    const g = document.createElement("div");
    g.className = "group";
    g.innerHTML = `<div class="group-head"><span class="group-name">${name}</span><button class="link" type="button"></button></div><div class="checks"></div>`;
    const box = g.querySelector(".checks");
    const toggleAll = g.querySelector(".link");
    const refreshToggle = () => { toggleAll.textContent = types.every((t) => !disabled.has(t)) ? "Turn off all" : "Turn on all"; };
    for (const t of types) {
      const l = document.createElement("label");
      l.className = "check";
      l.innerHTML = `<input type="checkbox"><span class="box">${CHECK}</span><span></span>`;
      l.lastChild.textContent = SHORT[t] || PS.LABELS[t];
      l.title = PS.LABELS[t];
      const input = l.querySelector("input");
      input.dataset.type = t;
      input.checked = !disabled.has(t);
      input.addEventListener("change", () => { input.checked ? disabled.delete(t) : disabled.add(t); persist(); refreshToggle(); });
      box.appendChild(l);
    }
    toggleAll.addEventListener("click", () => {
      const turnOn = !types.every((t) => !disabled.has(t));
      for (const t of types) turnOn ? disabled.delete(t) : disabled.add(t);
      box.querySelectorAll("input").forEach((i) => { i.checked = turnOn; });
      persist(); refreshToggle();
    });
    refreshToggle();
    g._refresh = refreshToggle;
    groups.appendChild(g);
  }
  updateCount();
  syncPresets();

  // Your words
  const lists = { customHide: [...(s.customHide || [])], neverFlag: [...(s.neverFlag || [])] };
  const wordUI = (key, form, input, list, cls) => {
    const draw = () => {
      $(list).innerHTML = "";
      for (const w of lists[key]) {
        const c = document.createElement("span");
        c.className = "wchip " + cls;
        c.innerHTML = '<span></span><button type="button"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg></button>';
        c.firstChild.textContent = w;
        c.querySelector("button").setAttribute("aria-label", "Remove " + w);
        c.querySelector("button").addEventListener("click", () => { lists[key] = lists[key].filter((x) => x !== w); save({ [key]: lists[key] }); draw(); });
        $(list).appendChild(c);
      }
    };
    $(form).addEventListener("submit", (e) => {
      e.preventDefault();
      const w = $(input).value.trim().replace(/\s+/g, " ");
      if (w.length < 2 || lists[key].some((x) => x.toLowerCase() === w.toLowerCase()) || lists[key].length >= 200) { $(input).select(); return; }
      lists[key].push(w); save({ [key]: lists[key] }); $(input).value = ""; draw();
    });
    draw();
  };
  wordUI("customHide", "hideForm", "hideInput", "hideList", "");
  wordUI("neverFlag", "neverForm", "neverInput", "neverList", "never");

  // This site: the open tab's page tells us its host name (nothing else).
  chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
    if (!tab) return;
    chrome.tabs.sendMessage(tab.id, { type: "promptscrub:host" }).then((r) => {
      if (!r || !r.host) return;
      const hostName = r.host;
      let paused = new Set(s.pausedSites || []);
      const draw = () => {
        const isOn = !paused.has(hostName);
        $("siteName").textContent = hostName.replace(/^www\./, "");
        $("siteOn").disabled = false;
        $("siteOn").checked = isOn;
        $("siteBox").classList.toggle("off", !isOn);
        $("siteCap").textContent = isOn ? "Protected on this site" : "Paused on this site";
      };
      $("siteOn").addEventListener("change", () => {
        $("siteOn").checked ? paused.delete(hostName) : paused.add(hostName);
        save({ pausedSites: [...paused] }); draw();
      });
      draw();
    }).catch(() => {});
  });
});

chrome.storage.local.get({ protectedCount: 0 }, (s) => { $("count").textContent = s.protectedCount.toLocaleString(); });

$("try").addEventListener("input", () => {
  const v = $("try").value;
  $("out").textContent = v ? PS.redact(v).text : "Redacted text appears here.";
});

$("openCleaner").addEventListener("click", () => { chrome.tabs.create({ url: chrome.runtime.getURL("clean.html") }); window.close(); });

// ---------------------------------------------------------------- tabs --
const TABS = ["protect", "detect", "tools"];
function showTab(name, focus) {
  for (const t of TABS) {
    const on = t === name;
    $("tab-" + t).setAttribute("aria-selected", String(on));
    $("tab-" + t).tabIndex = on ? 0 : -1;
    $("panel-" + t).hidden = !on;
  }
  if (focus) $("tab-" + name).focus();
  chrome.storage.local.set({ popupTab: name });
}
for (const t of TABS) $("tab-" + t).addEventListener("click", () => showTab(t));
document.querySelector("nav").addEventListener("keydown", (e) => {
  const i = TABS.findIndex((t) => $("tab-" + t).getAttribute("aria-selected") === "true");
  if (e.key === "ArrowRight") showTab(TABS[(i + 1) % TABS.length], true);
  if (e.key === "ArrowLeft") showTab(TABS[(i + TABS.length - 1) % TABS.length], true);
});
chrome.storage.local.get({ popupTab: "protect" }, (s) => showTab(TABS.includes(s.popupTab) ? s.popupTab : "protect"));

// ------------------------------------------------- this tab right now --
// The page reports only two numbers (no text) for the toolbar badge.
chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
  if (!tab) return;
  chrome.storage.session.get("tab_" + tab.id, (s) => {
    const st = s && s["tab_" + tab.id];
    if (!st) return;
    if (st.paused) { $("live").textContent = "–"; $("liveCap").textContent = "paused on this site"; return; }
    $("live").textContent = st.live;
    $("liveBox").className = "metric " + (st.live ? "warn" : "ok");
    $("liveCap").textContent = st.live ? "sensitive in the message box now" : (st.hidden ? `clean · ${st.hidden} hidden in this chat` : "message box is clean");
  });
});

$("version").textContent = chrome.runtime.getManifest().version;
$("shortcuts").addEventListener("click", (e) => { e.preventDefault(); chrome.tabs.create({ url: "chrome://extensions/shortcuts" }); window.close(); });
