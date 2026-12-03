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
| **Live badge** | A small "2 sensitive" badge above the chat box updates as you type, cut or delete. |
| **Placeholders, not deletions** | `John Smith` becomes `[NAME_1]`, the same value always gets the same placeholder, so the AI can still follow the conversation. |
| **Restore on your screen** | When the reply says `[NAME_1]`, you see "John Smith". The AI never does. The lookup table lives only in the tab's memory and is gone when you close it. |

<p align="center">
  <img src="https://raw.githubusercontent.com/arpitahaque/promptscrub/main/docs/panel-light.png" width="380" alt="Review panel, light theme">
  <img src="https://raw.githubusercontent.com/arpitahaque/promptscrub/main/docs/panel-dark.png" width="380" alt="Review panel, dark theme">
</p>

The panel follows the site's light or dark theme and lives in a closed shadow root, so the website can neither
restyle it nor read what it shows. Values in the panel are partly masked.

## What it detects

| Group | Types |
|---|---|
| **Secrets** | API keys and tokens (OpenAI, Anthropic, AWS, GitHub, GitLab, Google, Stripe, Slack, Twilio, SendGrid, Hugging Face, npm, PyPI, Shopify, Discord, Telegram, Square, Azure, DigitalOcean, JWTs, `Authorization: Bearer` headers, `.env` secrets), passwords (`password: …`, `.env`, JSON), private keys (PEM, SSH, PGP), database connection strings, links that carry a password or signature |
| **Identity** | Names (from context such as "my manager …", "Patient …", "Dr. …", greetings, sign-offs, and known first + last names, plus later mentions of the same person), SSNs, passports, driver's licenses, EIN/ITIN, Medicare MBI, UK National Insurance, Canada SIN, India PAN and Aadhaar, dates of birth |
| **Financial** | Card numbers (Luhn-checked), IBANs (mod-97-checked), Bitcoin and Ethereum wallets, account, routing, policy, member and medical record numbers, VINs (check digit) |
| **Contact & location** | Emails, US and international phone numbers, street addresses, "City, ST 12345" lines, IPv4/IPv6 and MAC addresses |

Checksums (Luhn, mod-97, Verhoeff, VIN) and context words keep false alarms low: version numbers, order
numbers, ISBNs, UUIDs, prices and code are left alone. Each group and type can be switched off.

<p align="center"><img src="https://raw.githubusercontent.com/arpitahaque/promptscrub/main/docs/settings.png" width="620" alt="Settings in light and dark mode"></p>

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

PromptScrub makes **no network requests** and has no server. It asks for one permission (`storage`, for your
settings) and runs only on the AI chat sites listed in [`manifest.json`](https://github.com/arpitahaque/promptscrub/blob/main/extension/manifest.json).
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
- Checks text typed or pasted into the chat box. It does not scan uploaded files or images.
- AI sites change their pages often; if a site redesign breaks send interception, the paste guard and badge still work.
- The placeholder table is per tab and is cleared on reload, so restore only works within the current page session.

## Related work

Several Chrome extensions solve similar problems, which shows the need is real. **Rescriber**, **Caviard**,
**OfflineRedact**, **PrivacyScrubber**, **Prompt Armour** and **Offsend** all redact personal data or secrets
locally before a prompt is sent; enterprise DLP products such as **Strac** do it with central policies.
Microsoft **Presidio** and Protect AI's **LLM Guard** are developer libraries for the same task on servers.

PromptScrub's aims are: fully open source with zero dependencies; one engine that covers both personal data
and developer secrets; a published, reproducible evaluation against a baseline with an untouched holdout set;
automated tests against the real editors AI sites use; and keeping the placeholder table in memory only rather
than in browser storage.

## Project layout

```
extension/
  manifest.json   Chrome Manifest V3
  detector.js     detection and redaction engine (shared with the tests)
  content.js      paste guard, send guard, badge, restore, panel UI
  popup.html/js   settings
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
