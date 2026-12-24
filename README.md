<p align="center">
  <img src="Icon.png" width="110" alt="Qat Logo">
</p>

<p align="center">
  Qat is a lightweight Chromium browser with a liquid-glass toolbar, built-in ad and malware protection, productivity tools, and an AI assistant that can interact with web pages.
</p>

<br>

Qat is built on castLabs Electron so DRM video (like Netflix) plays out of the box. It is mainly developed and tested on Windows.

<br>

## Features

### Tabs, Navigation & UI
- **Tab Management & Session Restore:** Automatic tab sleeping (configurable timeout) to save RAM, live RAM indicator in the toolbar, tab pinning, muting, tab groups, duplicate tab, move to new window, reopen closed tabs (`Ctrl+Shift+T`), and automatic session save/restore.
- **Split View, Vertical Tabs & Workspaces:** Side-by-side split view with adjustable divider, collapsible vertical tabs sidebar, and separate workspaces to organize tabs.
- **Glass Toolbar:** Adapts its light/dark tone to the active page.
- **Smart Omnibox:** Autocomplete from history, bookmarks, Google suggestions, and `tab:` prefix switching across open tabs.
- **Incognito Mode:** Dedicated `--incognito` window with in-memory session isolation, Incognito indicator badge, and `qat://incognito` landing page.

### Security, Privacy & Malware Protection
- **Ad & Tracker Blocking:** Powered by Ghostery's adblocker engine with EasyList and optional Deep Scan DNS/filter lists, toggleable per site from the shield button.
- **Offline Scam & Malware Classifier:** Built-in URL character-ngram + 23-feature page/TLS classifier (`scam-model.js`) that runs locally with zero lag and no API key required, or optionally via your AI provider.
- **Static Download Malware Scanner:** Scans downloaded executables and scripts (`pe-scanner.js`) by reading raw bytes only (never executing files) using PE header/entropy/API checks and MalwareBazaar SHA-256 lookups. Blocks opening dangerous or still-scanning files.
- **Anti-Fingerprinting & Cookie Banner Blocking:** Randomizes canvas, WebGL/WebGL2, audio, and hardware properties per session, and auto-hides/rejects cookie consent popups.
- **Force HTTPS & Cookie Policy:** Upgrades known non-local HTTP hosts to HTTPS and supports per-site third-party cookie blocking.
- **Site Info & Permissions UI:** View TLS/certificate details (opens in Windows Certificate Viewer), page performance stats, delete cookies for the current site, and manage per-site permissions (camera, microphone, notifications, geolocation, etc.).

### Productivity & Data
- **Bookmarks & Sync:** Star popup (`Ctrl+D`) with folder picker and "+ New folder", drag-and-drop bookmark/folder reordering, right-click menu, Chrome import, Netscape HTML import/export, and optional private GitHub Gist sync.
- **Download Manager:** Live progress, pause/resume/cancel, open/show in folder, and malware scan verdicts (`qat://downloads` or toolbar popup).
- **Built-in Password Manager & Autofill:** Encrypted local credential storage via OS keychain (`safeStorage`), save prompts on login, autofill, password generator, and CSV export (`qat://passwords`).
- **Page Translation & Reader Mode:** Built-in page translation with a sand-wind animation and one-click restore, plus distraction-free Reader Mode.
- **Page Tools:** Find in page (`Ctrl+F`), print (`Ctrl+P`), save page (`Ctrl+S`), view source (`Ctrl+U`), and Task Manager (`qat://tasks`).
- **Clear Browsing Data:** Erase history (with time range), cookies, cache, site storage, downloads, passwords, and permissions (`qat://clear-data`).
- **Chrome Extensions:** Import from Chrome or load unpacked extensions, with up to 4 pinned to the toolbar.
- **Auto-Updater:** Automatically checks GitHub Releases on startup and every 4 hours, with a manual check in Settings.

### AI Assistant
- Chat in the sidebar using NVIDIA NIM, OpenRouter, OpenAI, or any OpenAI-compatible endpoint (Ollama, LM Studio, custom servers).
- **Browser Agent Mode:** View, read, click, type, scroll, drag, search Google, and switch tabs with an on-page cursor.
- **Attachments & Slash Commands:** Upload images, PDFs, text, and code files, or use `/new`, `/retry`, `/model`, `/translate`.
- **Quick Ask (`Ctrl+Space`):** Per-tab floating AI popup.

<br>

## Getting Started

Requires Node.js 20+ and Git.

```bash
git clone https://github.com/Ayan-Nalawade/Qat.git
cd Qat
npm install
npm start
```

`npm install` downloads the castLabs Electron binary from GitHub, which may take a moment.

### Building & Testing
- Run tests: `npm test`
- Build Windows installer & portable exe: `npm run dist` (or double-click `build.bat`)

<br>

## Setting up AI

Open Settings (`qat://settings`) and choose a provider:

| Provider | Key needed |
| --- | --- |
| NVIDIA NIM | Free API Key from build.nvidia.com |
| OpenRouter | API Key from openrouter.ai |
| OpenAI | API Key from platform.openai.com |
| Custom / Ollama | Base URL of an OpenAI-compatible server (e.g. `http://localhost:11434/v1`) |

API keys and saved passwords are encrypted locally using your OS keychain (Electron `safeStorage`).

<br>

## Shortcuts

| Shortcut | Command |
| --- | --- |
| `Ctrl+Space` | Quick Ask (Current Tab) |
| `Ctrl+T` / `Ctrl+W` | New Tab / Close Tab |
| `Ctrl+Shift+T` | Reopen Closed Tab |
| `Ctrl+Shift+N` | New Incognito Window |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Next Tab / Previous Tab |
| `Ctrl+L` | Focus Address Bar |
| `Ctrl+D` | Bookmark Tab |
| `Ctrl+Shift+B` | Toggle Bookmarks Bar |
| `Ctrl+H` / `Ctrl+J` | History / Downloads |
| `Ctrl+Shift+Delete` | Clear Browsing Data |
| `Ctrl+F` | Find in Page |
| `Ctrl+P` / `Ctrl+S` | Print / Save Page |
| `Ctrl+R` / `F5` | Reload |
| `Alt+Left` / `Alt+Right` | Back / Forward |
| `Ctrl+=` / `Ctrl+-` / `Ctrl+0` | Zoom In / Out / Reset |
| `F11` | Fullscreen |
| `Ctrl+Shift+I` | Developer Tools |

<br>

## Internal Pages

- `qat://settings` : Configure AI, privacy, ad blocking, scam check, vertical tabs, updates, and reset.
- `qat://history` : Search, delete, prune, or export browsing history.
- `qat://downloads` : Manage downloads and view static malware scan results.
- `qat://passwords` : View, add, generate, copy, or export saved logins.
- `qat://clear-data` : Clear browsing data by category and time range.
- `qat://bookmarks` : Organize bookmarks, folders, Chrome imports, and Netscape HTML import/export.
- `qat://extensions` : Manage, import, or load unpacked Chrome extensions.
- `qat://safety` : View cached site safety verdicts.
- `qat://tasks` : View per-process CPU and memory usage.

<br>

## Project Structure

```
src/
  main.js             Window, tabs, split view, shortcuts, IPC, and auto-updater
  ai.js, agent.js     AI provider config, streaming chat, and browser automation tools
  site.js             Site info popup, TLS inspection, and scam scan orchestration
  scam-model.js       Offline URL n-gram + page/TLS scam & malware classifier
  pe-scanner.js       Static PE binary & script malware scanner
  block.js            Ghostery adblocker + filter list worker
  privacy.js          Anti-fingerprinting and cookie-banner blocking
  cookie-policy.js    Per-site third-party cookie filtering
  permissions.js      Site permission prompts and persistence
  downloads.js        Download manager + static scan integration
  passwords.js        Encrypted credential store
  translate.js        Page translation with sand-wind particle effect
  reader.js           Article extraction and reader view HTML
  bookmarks.js, bookmark-io.js, history.js, extensions.js, gist.js
  tab-state.js, session-store.js, navigation.js, browser-settings.js
  ui/                 Toolbar, vertical tabs, sidebar chat, quick ask, and glass shader
  pages/              Internal qat:// pages
test/                 Automated unit and contract tests
```

<br>

## Notes

- Mainly developed and tested on Windows (some features like the native Certificate Viewer are Windows-specific).
- Automated scam and malware checks reduce risk but are not a guarantee; always use caution with untrusted sites and downloads.
