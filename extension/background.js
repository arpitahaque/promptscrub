// PromptScrub background script.
// - Relays the keyboard shortcut to the open tab.
// - Opens the "Clean a file" page.
// - Adds right-click items for text selected in a chat message box:
//   "Redact" and "Always hide".
// - Keeps the toolbar badge up to date: "OFF" when paused; otherwise a red
//   count when the message box holds sensitive data, or a green count of
//   values hidden in that chat. Pages report only these two numbers, never
//   any text; they are kept in session memory and cleared when Chrome closes.
const DEFAULTS = { enabled: true };
const RED = "#d4342c", GREEN = "#10a37f", GREY = "#6b7280";

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "scrub-message") return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab && tab.id != null) chrome.tabs.sendMessage(tab.id, { type: "promptscrub:scrub" }).catch(() => {});
});

const enabled = () => new Promise((r) => chrome.storage.sync.get(DEFAULTS, (s) => r(s.enabled !== false)));

async function paint(tabId, st, on) {
  if (on === undefined) on = await enabled();
  let text = "", color = GREEN, title = "PromptScrub";
  if (!on) { text = "OFF"; color = GREY; title = "PromptScrub is paused"; }
  else if (st && st.paused) { text = "OFF"; color = GREY; title = "PromptScrub is paused on this site"; }
  else if (st && st.live) { text = String(st.live > 99 ? "99+" : st.live); color = RED; title = `PromptScrub: ${st.live} sensitive item${st.live === 1 ? "" : "s"} in the message box`; }
  else if (st && st.hidden) { text = String(st.hidden > 99 ? "99+" : st.hidden); color = GREEN; title = `PromptScrub: ${st.hidden} item${st.hidden === 1 ? "" : "s"} hidden in this chat`; }
  else if (st) title = "PromptScrub: protecting this chat";
  const opt = tabId == null ? {} : { tabId };
  try {
    await chrome.action.setBadgeText(Object.assign({ text }, opt));
    await chrome.action.setBadgeBackgroundColor(Object.assign({ color }, opt));
    if (chrome.action.setBadgeTextColor) await chrome.action.setBadgeTextColor(Object.assign({ color: "#ffffff" }, opt));
    await chrome.action.setTitle(Object.assign({ title }, opt));
  } catch (_) { /* tab closed */ }
}

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (!msg) return;
  if (msg.type === "promptscrub:open-cleaner") chrome.tabs.create({ url: chrome.runtime.getURL("clean.html") });
  if (msg.type === "promptscrub:state" && sender.tab && sender.tab.id != null) {
    const st = { live: Math.max(0, msg.live | 0), hidden: Math.max(0, msg.hidden | 0), paused: !!msg.paused };
    chrome.storage.session.set({ ["tab_" + sender.tab.id]: st });
    paint(sender.tab.id, st);
  }
});

// A new page in the tab starts fresh.
chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.status === "loading" && info.url) { chrome.storage.session.remove("tab_" + tabId); paint(tabId, null); }
});
chrome.tabs.onRemoved.addListener((tabId) => chrome.storage.session.remove("tab_" + tabId));

// Turning protection on or off repaints every tab.
async function repaintAll() {
  const on = await enabled();
  await paint(null, null, on);
  const all = await chrome.storage.session.get(null);
  const tabs = await chrome.tabs.query({});
  for (const t of tabs) await paint(t.id, all["tab_" + t.id] || null, on);
}
chrome.storage.onChanged.addListener((changes, area) => { if (area === "sync" && "enabled" in changes) repaintAll(); });
// Right-click menu, only on the AI chat sites PromptScrub runs on.
const CHAT_SITES = ["https://aistudio.google.com/*", "https://character.ai/*", "https://chat.deepseek.com/*", "https://chat.mistral.ai/*", "https://chat.openai.com/*", "https://chat.qwen.ai/*", "https://chat.z.ai/*", "https://chatgpt.com/*", "https://claude.ai/*", "https://copilot.com/*", "https://copilot.microsoft.com/*", "https://gemini.google.com/*", "https://grok.com/*", "https://huggingface.co/chat/*", "https://kimi.moonshot.cn/*", "https://lmarena.ai/*", "https://m365.cloud.microsoft/*", "https://notebooklm.google.com/*", "https://pi.ai/*", "https://poe.com/*", "https://www.kimi.com/*", "https://www.meta.ai/*", "https://www.perplexity.ai/*", "https://www.phind.com/*", "https://x.com/i/grok*", "https://you.com/*"];
function createMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: "ps-redact", title: "Redact \u201c%s\u201d", contexts: ["selection"], documentUrlPatterns: CHAT_SITES });
    chrome.contextMenus.create({ id: "ps-always", title: "Always hide \u201c%s\u201d", contexts: ["selection"], documentUrlPatterns: CHAT_SITES });
  });
}
function handleMenu(info, tab) {
  if (!tab || tab.id == null || !["ps-redact", "ps-always"].includes(info.menuItemId)) return;
  const msg = { type: "promptscrub:redact-selection", always: info.menuItemId === "ps-always", editable: !!info.editable };
  chrome.tabs.sendMessage(tab.id, msg, info.frameId != null ? { frameId: info.frameId } : undefined).catch(() => {});
}
chrome.contextMenus.onClicked.addListener(handleMenu);

chrome.runtime.onInstalled.addListener((d) => {
  createMenus();
  repaintAll();
  if (d && d.reason === "install") chrome.tabs.create({ url: chrome.runtime.getURL("welcome.html") });
});
chrome.runtime.onStartup.addListener(repaintAll);
