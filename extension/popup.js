"use strict";
const DEFAULTS = { enabled: true, pasteMode: "ask", sendGuard: true, restore: true, disabledTypes: [] };
const PS = globalThis.PromptScrub;
const $ = (id) => document.getElementById(id);
const save = (obj) => chrome.storage.sync.set(obj);
const SHORT = {
  API_KEY: "API keys & tokens", CONNECTION_STRING: "Database URLs", SECRET_URL: "Links with tokens",
  PRIVATE_KEY: "Private keys", PASSWORD: "Passwords", NAME: "Names", SSN: "SSNs", GOVERNMENT_ID: "Passport, license, IDs",
  DATE_OF_BIRTH: "Dates of birth", CREDIT_CARD: "Card numbers", IBAN: "Bank accounts", CRYPTO_WALLET: "Crypto wallets",
  ACCOUNT_ID: "Account & record no.", EMAIL: "Emails", PHONE: "Phone numbers", ADDRESS: "Addresses", IP_ADDRESS: "IP & MAC addresses",
};
const CHECK = '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';

chrome.storage.sync.get(DEFAULTS, (s) => {
  const setOff = (on) => {
    document.body.classList.toggle("off", !on);
    $("status").textContent = on ? "Protecting your AI chats" : "Paused";
  };
  $("enabled").checked = s.enabled;
  setOff(s.enabled);
  $("enabled").addEventListener("change", () => { save({ enabled: $("enabled").checked }); setOff($("enabled").checked); });

  for (const k of ["sendGuard", "restore"]) {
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
  const persist = () => { save({ disabledTypes: [...disabled] }); updateCount(); };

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
    groups.appendChild(g);
  }
  updateCount();
});

chrome.storage.local.get({ protectedCount: 0 }, (s) => { $("count").textContent = s.protectedCount.toLocaleString(); });

$("try").addEventListener("input", () => {
  const v = $("try").value;
  $("out").textContent = v ? PS.redact(v).text : "Redacted text appears here.";
});
