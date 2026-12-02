# Privacy policy

**PromptScrub does not collect, store, transmit or sell any data.**

- All detection and redaction runs inside your browser, in the page you are using.
- The extension makes **no network requests** of its own and has no server.
- The table that maps placeholders such as `[NAME_1]` back to the original
  values lives only in the memory of the open tab. It is discarded when the tab
  is closed or reloaded and is never written to disk.
- Your settings (on/off switches, paste mode, which data types to detect) are
  saved with `chrome.storage.sync` so they follow your Chrome profile.
- A single number, how many items PromptScrub has redacted, is saved with
  `chrome.storage.local` on your device. No text is ever stored.
- The extension only runs on the AI chat sites listed in `manifest.json`
  and requests no other permissions besides `storage`.

Questions: arpitakaiser@gmail.com
