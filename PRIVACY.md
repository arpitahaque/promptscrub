# Privacy policy

**PromptScrub does not collect, store, transmit or sell any data.**

- All detection and redaction runs inside your browser, in the page you are using.
- The extension makes **no network requests** of its own and has no server.
- The table that maps placeholders such as `[NAME_1]` back to the original
  values lives only in the memory of the open tab. It is discarded when the tab
  is closed or reloaded and is never written to disk.
- Files you add to an AI chat, or open on the "Clean a file" page, are read in
  your browser only. Their contents are never uploaded by PromptScrub and are
  never saved; only the cleaned copy you choose is handed to the site or
  downloaded to your computer.
- Your settings (on/off switches, paste mode, which data types to detect, your
  "Always hide" and "Never flag" words, and sites you paused) are
  saved with `chrome.storage.sync` so they follow your Chrome profile.
- A single number, how many items PromptScrub has redacted, is saved with
  `chrome.storage.local` on your device. No text is ever stored.
- For the toolbar badge, each chat tab reports two numbers (items in the message
  box now, values hidden so far) to the extension. They are kept in
  `chrome.storage.session`, which lives in memory and is cleared when Chrome
  closes. No text is included.
- The extension only runs on the AI chat sites listed in `manifest.json`
  and requests only `storage` (settings) and `contextMenus` (the right-click
  *Redact* item, shown only on those sites).

Questions: arpitakaiser@gmail.com
