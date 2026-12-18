# Chrome Web Store listing

Everything needed to fill in the Chrome Web Store Developer Dashboard for PromptScrub.
Upload `promptscrub-v0.2.0.zip` from the GitHub release (the zip of the `extension/` folder, built by `store/build_zip.sh`).

## Store listing tab

**Name** (from manifest): PromptScrub: PII Redactor for AI Chats

**Summary** (from manifest, 132 characters max):
Catches names, IDs, card numbers, API keys and passwords before you send them to ChatGPT, Claude or Gemini. 100% local.

**Category:** Tools

> Keep the description free of long lists of brand or product names: the first submission was rejected for keyword stuffing ("Yellow Argon") because it listed every supported site and API provider.

**Language:** English

**Description:** (also in `store/description.txt`)

```
Stop sharing private data with AI chats by accident.

PromptScrub catches names, government IDs, card numbers, API keys and passwords in what you type, paste or upload to AI chat tools such as ChatGPT, Claude and Gemini. It swaps them for placeholders like [NAME_1] before you send. When the AI replies with [NAME_1], you see the real name on your screen. The AI never does.

HOW IT WORKS
• Live check: a small bar above the chat box shows how many private items it holds, with a one-click Redact button.
• Placeholder chips: after redacting, hover a chip to preview the real value or click × to put one value back.
• Select to hide: select any text in the chat box and choose Redact, or right-click it.
• Paste guard: paste text with private data and choose a redacted copy, the original, or cancel.
• Send guard: press Enter with private data still in the box and the message is held until you decide.
• File check: PDF, Word and text files you add to a chat are checked first. Upload a cleaned copy, the original, or cancel.
• Clean a file: clean a PDF, Word or text file in your browser and download the result.
• Real values in replies: placeholders in the AI's answer are shown with the original values, marked in green, on your screen only.
• Undo for every redaction, and a keyboard shortcut (Alt+Shift+S).

WHAT IT CATCHES
• Secrets: API keys and access tokens from common developer services, passwords, private keys, database connection strings and links that contain tokens
• Identity: names, Social Security numbers, passport and driver's license numbers, tax IDs and dates of birth
• Financial: card numbers, bank account numbers and SWIFT codes, crypto wallet addresses
• Records: account, medical record, insurance, case and ORCID numbers
• Contact: email addresses, phone numbers, street addresses, social profile links and IP addresses
• Your own words: add company, project or client names to always hide them, and words it should never flag

YOU ARE IN CONTROL
Choose which kinds of data to detect, use a quick preset, pause it on one site, or turn it off from the toolbar. The icon shows a red count when your message holds private data.

PRIVATE BY DESIGN
• Runs entirely in your browser. No servers, no accounts, no network requests.
• Nothing you type is stored. Placeholders and their real values live only in the open tab's memory and are cleared when you close it.
• Two permissions: storage (your settings) and context menus (the right-click Redact item). It runs only on AI chat websites.
• Free and open source: https://github.com/arpitahaque/promptscrub

PromptScrub uses patterns, checksums and context to find private data. It catches the most common formats but cannot catch everything, so keep an eye on what you share.
```

**Graphics:**

| Field | File |
|---|---|
| Store icon (128x128) | `extension/icons/icon128.png` |
| Screenshots (1280x800, rebuilt by `store/make_screenshots.py`) | `store/screenshot-1-live.png`, `store/screenshot-2-redacted.png`, `store/screenshot-3-files.png`, `store/screenshot-4-select.png`, `store/screenshot-5-restore.png` (store allows 5; `screenshot-6-settings.png` is spare) |
| Small promo tile (440x280) | `store/promo-small-440x280.png` |
| Marquee promo tile (1400x560, optional) | `store/promo-marquee-1400x560.png` |

**Official URL / Homepage:** https://github.com/arpitahaque/promptscrub
**Support URL:** https://github.com/arpitahaque/promptscrub/issues

## Privacy practices tab

**Single purpose:**
PromptScrub detects personal and secret data in text typed or pasted into AI chat websites and lets the user replace it with placeholders before the message is sent.

**Permission justification, `storage`:**
Saves the user's settings (on/off, paste behaviour, which data types to detect, the user's own "always hide" and "never flag" words, sites the user paused) and a single count of items redacted. Session storage holds two numbers per open chat tab for the toolbar badge, cleared when Chrome closes. No message text is stored.

**Permission justification, `contextMenus`:**
Adds "Redact" and "Always hide" items to the right-click menu for text the user selects in the chat input box, shown only on the supported AI chat sites. Choosing one replaces the selection with a placeholder on the page; nothing is sent anywhere.

**Host permission justification (content scripts on AI chat sites):**
The extension must read the text in the chat input box on these AI chat sites to detect personal data before it is sent, and replace it with placeholders when the user chooses. It runs only on the listed AI chat domains.

**Are you using remote code?** No. All code is included in the package. PDF.js (Apache-2.0) is bundled in `vendor/pdfjs/` and loaded from the extension itself, only when the user adds a PDF.

**Data usage:** PromptScrub does **not** collect or transmit any user data. Leave every data-type box unchecked.

Certify all three disclosures:
- I do not sell or transfer user data to third parties, outside of the approved use cases.
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for lending purposes.

**Privacy policy URL:** https://github.com/arpitahaque/promptscrub/blob/main/PRIVACY.md

## Distribution tab

**Visibility:** Public
**Regions:** All regions
**Pricing:** Free
