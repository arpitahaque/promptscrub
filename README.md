<p align="center"><img src="https://raw.githubusercontent.com/arpitahaque/promptscrub/main/extension/icons/icon128.png" width="96" alt="PromptScrub icon"></p>

<h1 align="center">PromptScrub</h1>

<p align="center"><b>Keep names, IDs, card numbers, API keys and passwords out of your AI chats.</b><br>
A Chrome extension that catches private data before you send it to ChatGPT, Claude or Gemini, swaps it for placeholders, and shows the real values back to you in the reply. 100% local.</p>

<p align="center"><a href="https://chromewebstore.google.com/detail/promptscrub-pii-redactor/lpejgabiccbnmkdbpclkaeekelamllbb"><b>➜ Add to Chrome from the Chrome Web Store</b></a></p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/promptscrub-pii-redactor/lpejgabiccbnmkdbpclkaeekelamllbb"><img src="https://img.shields.io/chrome-web-store/v/lpejgabiccbnmkdbpclkaeekelamllbb?label=Chrome%20Web%20Store&logo=googlechrome&logoColor=white&color=10a37f" alt="Chrome Web Store"></a>
  <a href="https://github.com/arpitahaque/promptscrub/actions/workflows/tests.yml"><img src="https://github.com/arpitahaque/promptscrub/actions/workflows/tests.yml/badge.svg" alt="tests"></a>
  <a href="https://doi.org/10.5281/zenodo.24745314"><img src="https://zenodo.org/badge/DOI/10.5281/zenodo.24745314.svg" alt="DOI"></a>
  <a href="https://github.com/arpitahaque/promptscrub/releases/latest"><img src="https://img.shields.io/github/v/release/arpitahaque/promptscrub" alt="release"></a>
  <img src="https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4?logo=googlechrome&logoColor=white" alt="Manifest V3">
  <img src="https://img.shields.io/badge/network%20requests-0-10a37f" alt="no network requests">
  <img src="https://img.shields.io/badge/dependencies-0-10a37f" alt="no dependencies">
  <a href="https://github.com/arpitahaque/promptscrub/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-green" alt="MIT"></a>
</p>

![PromptScrub demo](https://raw.githubusercontent.com/arpitahaque/promptscrub/main/docs/demo.gif)

## Why

People paste real work into AI chat tools every day: a patient note to summarize, an email thread to rewrite,
a config file with a live API key to debug. Once it is sent, it is stored on someone else's servers. Company
data-loss-prevention tools exist, but most people (students, clinic staff, freelancers, small businesses) have
nothing between their clipboard and the chat box.

PromptScrub sits in that gap. It runs inside the page, never sends anything anywhere, and works with the AI
tools people already use.

## What it does

| | |
|---|---|
| **Paste guard** | Paste text that contains private data and PromptScrub lists what it found. Choose *Paste redacted*, *Paste original* or *Cancel*, or set it to redact automatically. |
| **Send guard** | Press Enter or click Send with private data still in the box and the message is held. *Redact now* fixes it in place; *Send anyway* lets it through once. |
| **Chat-box bar** | Above the message box, "2 sensitive" updates as you type, with a one-click **Redact** button. After redacting, chips such as `[NAME_1]` show what was hidden: hover to preview the real value (on your screen only), or click × to put that one value back. |
| **Placeholders, not deletions** | `John Smith` becomes `[NAME_1]`, the same value always gets the same placeholder, so the AI can still follow the conversation. |
| **Restore on your screen** | When the reply says `[NAME_1]`, you see "John Smith". The AI never does. The lookup table lives only in the tab's memory and is gone when you close it. |
| **File guard** | Add a PDF, Word document, text file, CSV, JSON, `.env`, log or code file to a chat (file picker or drag and drop) and PromptScrub checks it first. Choose *Upload cleaned copy*, *Upload original* or *Cancel*. |
| **Clean a file** | A page in the PromptScrub menu that cleans PDF, Word, TXT, CSV, JSON, `.env` and other text files up to 25 MB, then lets you download or copy the cleaned version. |
| **Your words** | *Always hide* your own words (company, project or client names become `[CUSTOM_1]`); *Never flag* words it catches by mistake. Free. |
| **Pause on this site** | Turn protection off for one website without turning it off everywhere. |
| **Selection bar** | Select text in the message box (double-click or drag): a small *Redact · Always hide* bar appears just below it. |
| **Right-click to redact** | Or right-click the selection and choose *Redact* (one placeholder for the selection) or *Always hide* (adds it to your words). |
| **Undo** | Every one-click redaction can be undone for eight seconds (longer while you hover it). |
| **Toolbar badge** | The PromptScrub icon shows *OFF* when paused, a red count when the message box has sensitive data, and a green count of values hidden in that chat. |
| **Optional note for the AI** | Off by default. When on, redacted messages end with a short, unbranded note asking the AI to keep placeholders exactly as written. |
| **Choose what to detect** | Every type is on by default. Switch single types off, or use a quick preset (Developer, Healthcare, Finance, HR). Secrets stay on in every preset. |
| **Keyboard shortcut** | `Alt+Shift+S` (`Option+Shift+S` on Mac) redacts the message box in one step. Change it at `chrome://extensions/shortcuts`. |

<p align="center">
  <img src="https://raw.githubusercontent.com/arpitahaque/promptscrub/main/docs/panel-light.png" width="380" alt="Review panel, light theme">
  <img src="https://raw.githubusercontent.com/arpitahaque/promptscrub/main/docs/panel-dark.png" width="380" alt="Review panel, dark theme">
</p>

The panel follows the site's light or dark theme and lives in a closed shadow root, so the website can neither
restyle it nor read what it shows. Values in the panel are partly masked.

## What it detects

| Group | Types |
|---|---|
| **Secrets** | API keys and tokens (OpenAI, Anthropic, AWS, GitHub, GitLab, Google, Stripe, Slack, Twilio, SendGrid, Hugging Face, npm, PyPI, Shopify, Discord, Telegram, Square, Azure, DigitalOcean, JWTs, `Authorization: Bearer` headers, Linear, Notion, Groq, Replicate, Perplexity, Atlassian, Postman, Supabase, Databricks, Doppler, Mapbox, Grafana, Stripe webhook secrets, `.env` secrets), Slack, Discord and Teams webhook links, passwords (`password: …`, `.env`, JSON), private keys (PEM, SSH, PGP), database connection strings, links that carry a password or signature |
| **Identity** | Names (from context such as "my manager …", "Patient …", "Dr. …", greetings, sign-offs, and known first + last names, plus later mentions of the same person), SSNs (also any number labelled "SSN"), passports, driver's licenses, EIN/ITIN, Medicare MBI, UK National Insurance, Canada SIN, India PAN and Aadhaar, dates of birth |
| **Financial** | Card numbers (Luhn-checked), IBANs (mod-97-checked), SWIFT/BIC codes, Bitcoin and Ethereum wallets, account, routing, policy, member, medical record, NPI, insurance, loan and case numbers, US federal court dockets, VINs (check digit) |
| **Contact & location** | Emails, US and international phone numbers (also any number labelled phone, mobile, fax or WhatsApp), street addresses, "City, ST 12345" lines, IPv4/IPv6 and MAC addresses |

Checksums (Luhn, mod-97, Verhoeff, VIN) and context words keep false alarms low: version numbers, order
numbers, ISBNs, UUIDs, prices and code are left alone. Each group and type can be switched off.

<p align="center"><img src="https://raw.githubusercontent.com/arpitahaque/promptscrub/main/docs/settings.png" width="620" alt="Popup: Protect, Detect and Tools tabs"></p>

**Works on:** ChatGPT, Claude, Gemini, Google AI Studio, NotebookLM, Microsoft Copilot and Microsoft 365
Copilot, Perplexity, DeepSeek, Mistral Le Chat, Grok, Meta AI, Poe, HuggingChat, Qwen, Kimi, Pi, You.com,
Phind, Character.AI, LMArena and Z.ai.

## Install

**From the Chrome Web Store (recommended):** [PromptScrub on the Chrome Web Store](https://chromewebstore.google.com/detail/promptscrub-pii-redactor/lpejgabiccbnmkdbpclkaeekelamllbb) → **Add to Chrome**, then pin it from the puzzle-piece menu. Updates install automatically.

**From a release:**

1. Download the `promptscrub-v….zip` file from the [latest release](https://github.com/arpitahaque/promptscrub/releases/latest) and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the unzipped folder.

**From source:**

```bash
git clone https://github.com/arpitahaque/promptscrub.git
# then Load unpacked -> choose the promptscrub/extension folder
```

Works in Chrome, Edge, Brave and other Chromium browsers.

## Privacy

PromptScrub makes **no network requests** and has no server. It asks for two permissions (`storage`, for your
settings, and `contextMenus`, for the right-click *Redact* item) and runs only on the AI chat sites listed in [`manifest.json`](https://github.com/arpitahaque/promptscrub/blob/main/extension/manifest.json).
No text you type is ever stored; the only thing saved is a count of items redacted. Full policy:
[PRIVACY.md](https://github.com/arpitahaque/promptscrub/blob/main/PRIVACY.md).

## Evaluation

The detector is scored on synthetic prompts that imitate real requests (emails to rewrite, patient notes,
`.env` files, curl commands, CSV rows, bios) with planted fake values and look-alike decoys. A value counts as
caught only when **every letter and digit** of it is redacted. The baseline is a typical four-pattern regex filter
(email, US phone, SSN, 16-digit card).

The **holdout** set was written after the rules were finished and run once, with no changes afterwards.

| Holdout set (300 prompts, 577 sensitive values) | Recall | Precision | False alarms | Sensitive characters leaked |
|---|---:|---:|---:|---:|
| Simple regex baseline | 8.1% | 100.0% | 0 | 87.9% |
| **PromptScrub** | **98.4%** | **100.0%** | **0** | **0.1%** |

Every type scored 100% except passwords (14 of 23): values in `.env` files that contain `#` are cut short
because `#` is treated as the start of a comment. Per-type results are in
[docs/evaluation.md](https://github.com/arpitahaque/promptscrub/blob/main/docs/evaluation.md).

**Please read these numbers with care.** The prompts are synthetic and were written by the same person who
wrote the rules, so they are far tidier than real text. Real-world recall will be lower, especially for names
without any context (a bare "Priya" in the middle of a sentence is not flagged).

Reproduce:

```bash
npm test                 # unit tests (Node 18+)
npm run evaluate         # holdout evaluation
npm run test:browser     # real browser tests (Python + Playwright)
```

The browser tests load the extension into Chrome and drive it on a mock chat page and on the **real ProseMirror
editor** (used by ChatGPT and Claude) and the **real Quill editor** (used by Gemini): paste guard, send guard,
*Redact now* replacing text in place, *Send anyway*, restore in replies, and the panel closing when the data is
deleted.

## Limitations

- Pattern and context based, not a machine-learning model: unusual formats and names with no context can slip through.
- Checks text in the chat box and text-based files. It does not read images or scanned PDFs (no OCR), and PDFs are checked on the Clean a file page rather than on the chat page.
- Word and PDF files are cleaned to plain text, so their formatting is not kept.
- AI sites change their pages often; if a site redesign breaks send interception, the paste guard and badge still work.
- The placeholder table is per tab and is cleared on reload, so restore only works within the current page session.

## Related work

Several Chrome extensions solve similar problems, which shows the need is real. **Rescriber**, **Caviard**,
**OfflineRedact**, **PrivacyScrubber**, **Prompt Armour** and **Offsend** all redact personal data or secrets
locally before a prompt is sent; enterprise DLP products such as **Strac** do it with central policies.
Microsoft **Presidio** and Protect AI's **LLM Guard** are developer libraries for the same task on servers.

PromptScrub's aims are: fully open source and free, with every feature available to everyone; one engine that covers both personal data
and developer secrets; a published, reproducible evaluation against a baseline with an untouched holdout set;
automated tests against the real editors AI sites use; and keeping the placeholder table in memory only rather
than in browser storage.

## Project layout

```
extension/
  manifest.json   Chrome Manifest V3
  detector.js     detection and redaction engine (shared with the tests)
  content.js      paste guard, send guard, file guard, badge, restore, panel UI
  filetext.js     reads text files and Word documents in the browser
  clean.html/js   "Clean a file" page (PDF, Word, text)
  background.js   keyboard shortcut and opening the Clean a file page
  popup.html/js   settings
  vendor/pdfjs/   PDF.js 4.10.38 (Apache-2.0), used only to read PDFs on the Clean a file page
eval/             synthetic corpus (dev, test, holdout) and scoring
test/             unit tests (Node) and browser tests (Playwright)
docs/             demo, screenshots, evaluation results
```

## Citation

> Haque, A. (2026). *PromptScrub: Local PII and Secret Redaction for AI Chat Prompts* (Version 0.1.1) [Computer software]. Zenodo. https://doi.org/10.5281/zenodo.24745314

## Author

**Arpita Haque**, B.S. Computer Information Technology (cybersecurity minor), Minnesota State University Moorhead.
Also by the author: [PHI-Guard](https://github.com/arpitahaque/phi-guard) (HIPAA-aligned database security) and
[PhishLens](https://github.com/arpitahaque/phishlens) (explainable phishing email analysis).
[GitHub](https://github.com/arpitahaque) · [ORCID](https://orcid.org/0009-0001-7853-3611)

Icons in the interface are from [Lucide](https://lucide.dev) (ISC license).

## License

MIT
