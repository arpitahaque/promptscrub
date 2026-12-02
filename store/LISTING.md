# Chrome Web Store listing

Everything needed to fill in the Chrome Web Store Developer Dashboard for PromptScrub.
Upload `promptscrub-v0.1.1.zip` from the GitHub release (the zip of the `extension/` folder).

## Store listing tab

**Name** (from manifest): PromptScrub: PII Redactor for AI Chats

**Summary** (from manifest, 132 characters max):
Catches names, IDs, card numbers, API keys and passwords before you send them to ChatGPT, Claude or Gemini. 100% local.

**Category:** Privacy & Security

**Language:** English

**Description:**

```
Stop pasting private data into AI chats by accident.

PromptScrub catches names, government IDs, card numbers, API keys and passwords in the text you paste or type into ChatGPT, Claude, Gemini and other AI tools, and swaps them for placeholders like [NAME_1] before you send. When the AI replies with [NAME_1], you see the real name on your screen. The AI never does.

HOW IT WORKS
• Paste guard: paste text with private data and PromptScrub shows what it found. Paste a redacted copy, paste the original, or cancel. Or set it to redact automatically.
• Send guard: press Enter with private data still in the box and the message is held. "Redact now" fixes it in one click; "Send anyway" lets it through once.
• Live badge: a small counter above the chat box updates as you type.
• Real values in replies: placeholders in the AI's answer are shown with the original values, on your screen only.

WHAT IT CATCHES
• Secrets: API keys and tokens (OpenAI, Anthropic, AWS, GitHub, GitLab, Google, Stripe, Slack, Twilio, Hugging Face and more), passwords, private keys, database connection strings, links with tokens
• Identity: names, Social Security numbers, passport and driver's license numbers, tax IDs, dates of birth
• Financial: card numbers, bank accounts (IBAN), crypto wallets, account and medical record numbers
• Contact: emails, phone numbers, street addresses, IP addresses

PRIVATE BY DESIGN
• Runs 100% in your browser. No servers, no accounts, no network requests.
• Nothing you type is stored. Placeholders and their real values live only in the open tab's memory and disappear when you close it.
• One permission (storage, for your settings). Runs only on AI chat sites.
• Open source: https://github.com/arpitahaque/promptscrub

WORKS ON
ChatGPT, Claude, Gemini, Google AI Studio, NotebookLM, Microsoft Copilot, Perplexity, DeepSeek, Mistral, Grok, Meta AI, Poe, HuggingChat, Qwen, Kimi, Pi, You.com, Phind, Character.AI, LMArena and more.

PromptScrub uses patterns, checksums and context to find private data. It catches most common formats but cannot catch everything, so keep an eye on what you share.
```

**Graphics:**

| Field | File |
|---|---|
| Store icon (128x128) | `extension/icons/icon128.png` |
| Screenshots (1280x800) | `store/screenshot-1-paste.png`, `store/screenshot-2-send-guard.png`, `store/screenshot-3-restore.png`, `store/screenshot-4-settings.png` |
| Small promo tile (440x280) | `store/promo-small-440x280.png` |
| Marquee promo tile (1400x560, optional) | `store/promo-marquee-1400x560.png` |

**Official URL / Homepage:** https://github.com/arpitahaque/promptscrub
**Support URL:** https://github.com/arpitahaque/promptscrub/issues

## Privacy practices tab

**Single purpose:**
PromptScrub detects personal and secret data in text typed or pasted into AI chat websites and lets the user replace it with placeholders before the message is sent.

**Permission justification, `storage`:**
Saves the user's settings (on/off, paste behaviour, which data types to detect) and a single count of items redacted. No message text is stored.

**Host permission justification (content scripts on AI chat sites):**
The extension must read the text in the chat input box on these AI chat sites to detect personal data before it is sent, and replace it with placeholders when the user chooses. It runs only on the listed AI chat domains.

**Are you using remote code?** No. All code is included in the package.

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
