# Changelog

## 0.2.0 - 2026-12-17

- **File guard:** text files (TXT, CSV, JSON, `.env`, logs, code and more) and Word documents added to an
  AI chat, by file picker or drag and drop, are checked before the site receives them. Choose *Upload cleaned
  copy*, *Upload original* or *Cancel*.
- **Restored values are marked:** values PromptScrub shows back on your screen (in replies and file
  previews) get a soft green mark, drawn in PromptScrub's own layer without changing the site's page, so it
  is clear the AI received placeholders. Hover a marked value to see the placeholder the AI got.
- **PDFs in the chat:** PDFs added to an AI chat are now checked too (PDF.js loaded from the extension,
  only when needed). The file panel opens next to the message box.
- **Clean a file page:** cleans PDF, Word and text files up to 25 MB in the browser and downloads or copies
  the cleaned text. PDFs are read with PDF.js (Apache-2.0), bundled and run locally.
- **Keyboard shortcut:** `Alt+Shift+S` (`Option+Shift+S` on Mac) redacts the message box.
- **Panel buttons:** the main action fills the first row and the other choices sit side by side below,
  so they line up on every system font and window size.
- **Chat-box bar:** one-click *Redact* next to the "N sensitive" count, and chips for placeholders in the
  box: hover to preview the real value (on your screen only), × to put one value back. A value put back is
  not flagged again in that tab.
- **Optional note for the AI** (off by default): asks the AI to keep placeholders as written. No branding.
- **Quick presets** in *What to detect*: Everything (default), Developer, Healthcare, Finance, HR. They
  only switch the per-type boxes; secrets stay on in every preset.
- **Detection:** social profile links (LinkedIn, GitHub, GitLab, X, Facebook, Instagram, TikTok, Medium,
  Bluesky, YouTube, Reddit), ORCID iDs (checksum-verified), and street directions such as "19th St S". Values labelled "SSN", "phone", "fax", "mobile" or "WhatsApp" are caught even in unusual
  or test formats; short international numbers such as `+1 555-0199`; masked SSNs (`***-**-6789`); SWIFT/BIC;
  case, docket, NPI, insurance, loan and ticket numbers; US federal court dockets; 15 more API key formats;
  Slack, Discord and Teams webhook links. Names after a verb at the start of a sentence
  ("Call Priya Patel") are now found.
- **Your words (free):** an *Always hide* list (company, project or client names become `[CUSTOM_1]`) and a
  *Never flag* list for words caught by mistake. Used in chats, files and the Clean a file page.
- **Pause on this site:** switch protection off for one website from the Protect tab; the icon shows *OFF*.
- **Selection bar:** select text in the message box (double-click or drag) and a small *Redact | Always hide*
  bar appears just below it, next to the site's own formatting toolbar. Follows *Buttons in the chat box*.
- **Copilot's new address:** PromptScrub now also runs on copilot.com.
- **Right-click to redact:** select text in the message box and choose *Redact* (the selection becomes one
  placeholder, typed when it is a single detected item, otherwise `[CUSTOM_n]`) or *Always hide* (also adds it
  to your words). Shown only on supported chat sites. New permission: `contextMenus` (no install warning).
- **Undo:** every one-click redaction offers *Undo* for eight seconds, and stays while you hover it.
- **Welcome page** on first install: three steps, a try-it box and privacy facts.
- **Toolbar badge:** the PromptScrub icon shows *OFF* when paused, a red count when the message box holds
  sensitive data, and a green count of values hidden in that chat. Pages report only these two numbers,
  kept in session memory.
- **Popup in tabs:** Protect (live status and switches), Detect (presets and per-type boxes) and Tools
  (Clean a file, Try it, shortcut, version). It remembers the last tab.
- New settings: *Check files before upload*, *Buttons in the chat box*, *Ask the AI to keep placeholders*.
- No new permissions. Every feature is free.
- New browser test suites: files and the shortcut (`test/files_test.py`, 20 checks) and the chat-box bar,
  note and presets (`test/bar_test.py`, 18 checks).

## 0.1.1 - 2026-12-02

- Shortened the extension summary to fit the Chrome Web Store's 132-character limit.
- Added Chrome Web Store screenshots, promo tiles and listing text (`store/`).
- Archived on Zenodo with a DOI.

## 0.1.0 - 2026-12-02

First release.

- Chrome extension (Manifest V3) for ChatGPT, Claude, Gemini, Copilot, Perplexity, DeepSeek,
  Mistral, Grok, Poe, Meta AI, Google AI Studio, NotebookLM, HuggingChat and more.
- Paste guard (ask, redact automatically, or off), send guard with "Redact now" / "Send anyway",
  live badge, and on-screen restore of placeholders in replies.
- Detects 17 types: names, emails, phone numbers, SSNs, government IDs (passport, driver's license,
  EIN/ITIN, Medicare MBI, UK NI, Canada SIN, India PAN/Aadhaar), dates of birth, street addresses,
  card numbers (Luhn), IBANs (mod-97), crypto wallets, account/record numbers and VINs, IP and MAC
  addresses, API keys and tokens for 25+ providers, passwords, private keys, database connection
  strings and links that carry credentials.
- Consistent, reversible placeholders across a conversation.
- Light and dark themes that follow the site; UI isolated in a closed shadow root.
- Unit tests, browser tests against real ProseMirror and Quill editors, and a synthetic evaluation
  with an untouched holdout split.
