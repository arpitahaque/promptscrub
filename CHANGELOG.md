# Changelog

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
