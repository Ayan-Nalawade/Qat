<p align="center">
  <img src="Icon.png" width="96" alt="Qat">
</p>

<h1 align="center">Qat</h1>

<p align="center">
  <strong>An AI-powered browser featuring an in-browser agent and local security, plus a &lsquo;liquid glass&rsquo; interface.</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Engine-castLabs%20Electron%20(Chromium)-222222?style=flat-square" alt="Engine: castLabs Electron (Chromium)">
  <img src="https://img.shields.io/badge/Platform-Windows-0078D4?style=flat-square" alt="Platform: Windows">
  <img src="https://img.shields.io/badge/License-Source--Available-444444?style=flat-square" alt="License: Source-Available">
</p>

<p align="center">
  <a href="#ai-native-browsing">AI Agent</a> ·
  <a href="#built-for-browsing">Highlights</a> ·
  <a href="#quick-start">Quick Start</a> ·
  <a href="#ai-providers">Providers</a> ·
  <a href="#reference">Reference</a> ·
  <a href="#license">License</a>
</p>

---

Qat combines full Chromium support together with built-in Widevine DRM playback (using castLabs Electron) and an embedded AI &lsquo;Bring Your Own Model&rsquo; agent. You can pose questions, assign complex browser-related tasks (with an on-screen pointer) and ask Qat to perform Background Web Research &ndash; without needing to subscribe to any services, or be tied to online services.

<p align="center">
  <img src="assets/hero-agent.png" width="100%" alt="Qat browser with adaptive liquid-glass toolbar and AI sidebar">
</p>

---

## AI Native Browsing

Unlike most browsers which add a &lsquo;chat&rsquo; panel to the side, Qat utilises AI models as key co-users within browser tabs.

### On-Screen Browser Agent

Analyzes web pages and interacts with them (clicking, typing, selecting from drop-down menus, scrolling and tab management) using an on-screen pointer. It also automatically stops when you move away from, or close a tab.

### Background Web Search

Performs both Google and (as a backup) DuckDuckGo web searches and reads web pages in a secure off-screen environment &ndash; without affecting any open browser tabs.

### Quick Ask

Brings up a simple pop-up panel (`Ctrl+Space`) for each tab to provide summary information and answer questions (amongst other things) &ndash; without having to open the side-panel.

<p align="center">
  <img src="assets/quick-ask.png" width="100%" alt="Qat Quick Ask floating glass overlay over an active tab">
</p>

### Bring-Your-Own Model

Connects to NVIDIA NIM, OpenRouter, OpenAI and/or any locally-hosted OpenAI compatible service (such as Ollama or LM Studio, amongst others) and accepts image, PDF and text files &ndash; as well as using slash commands such as `/new`, `/retry`, `/model` and `/translate`.

---

## Built for Browsing

### Workspace & Interface

A smart &lsquo;liquid glass&rsquo; browser bar automatically changes to match the colour scheme of the current web page. A keyboard-accessible command centre (`Ctrl+K`) allows you to navigate between browser tabs, bookmarks and commands. Additional options include vertical tabs, dual panes for splitting browser areas, and dedicated workspaces to help organise different sets of work.

<p align="center">
  <img src="assets/workspace.png" width="100%" alt="Qat vertical tabs sidebar and Command Palette">
</p>

### Smart Address Bar & Reader

Auto-complete suggestions from browser history, bookmarks and Google are available, together with `tab:` switches. A &lsquo;Reader&rsquo; mode provides a clean, focused area for reading web pages and one-click translation of pages is also supported.

### Local Security & Privacy

#### Ad & Tracking Protection

Utilises Ghostery&rsquo;s ad-blocker (with both EasyList and additional optional &lsquo;Deep Scan&rsquo; lists) and allows individual site-specific control using a toolbar button.

#### Offline Scam & Phishing Detection

Analyzes web page and TLS information (and URLs) to identify potentially malicious sites &ndash; instantly and without requiring any API keys (optional AI-based analysis is also available). Furthermore, downloaded executable and script files are analysed from their raw data (files are never executed) using PE file and API heuristics as well as looking up SHA-256 hashes against MalwareBazaar to identify and prevent opening of malicious or currently-downloading files.

#### Enhanced Privacy

Anti-fingerprinting (for canvas, WebGL and other information) is enabled per-session. Cookie consent pop-up notifications are automatically suppressed and HTTPS is favoured. Users can also control which third-party cookies are accepted (and reject them) for specific sites. In-memory &lsquo;Incognito&rsquo; browser windows are also provided.

### Performance & Integration

#### Automatic Tab Suspension

Frees up memory for inactive browser tabs after a user-defined period. A real-time memory meter is shown in the browser bar and browser sessions are automatically saved and restored.

#### Chrome Add-ons

Import add-ons from Chrome and/or add (unpacked) add-ons. Up to four add-ons can be fixed to the browser bar.

#### Encrypted Passwords & Sync

Passwords and form data are securely stored and filled using your operating system&rsquo;s key storage facility (Electron&rsquo;s `safeStorage`). Bookmarks can be imported from Netscape format and there is optional synchronisation to private GitHub Gists. Automatic updates are also provided from GitHub Releases.

---

## Quick Start

To run Qat you will need both **Node.js 20+** and **Git**. Main development and testing takes place on Windows.

```bash
git clone https://github.com/Ayan-Nalawade/Qat.git
cd Qat
npm install
npm start
```

> **Note:** The `npm install` process will fetch the castLabs Electron binary from GitHub (which may take some time during initial set-up).

| Command | Function |
| --- | --- |
| `npm start` | Start Qat (development) |
| `npm test` | Execute tests |
| `npm run dist` | Create Windows NSIS and portable `.exe` files (or run `build.bat`) |

---

## AI Providers

Access `qat://settings` to choose your preferred AI service and model. Both API keys and stored logins are secured using your computer&rsquo;s key store (Electron&rsquo;s `safeStorage`).

<p align="center">
  <img src="assets/settings.png" width="100%" alt="Qat settings page with adaptive dark liquid-glass toolbar">
</p>

| Provider | Details |
| --- | --- |
| **NVIDIA NIM** | Free key from `build.nvidia.com` |
| **OpenRouter** | API key from `openrouter.ai` |
| **OpenAI** | API key from `platform.openai.com` |
| **Custom / Ollama** | URL of any OpenAI compatible service (for example `http://localhost:11434/v1`) |

---

## Reference

<details>
<summary><strong>Keyboard Shortcuts</strong></summary>

| Shortcut | Action |
| --- | --- |
| `Ctrl+Space` | Quick Ask (current tab) |
| `Ctrl+K` | Command Centre |
| `Ctrl+T` / `Ctrl+W` | New Tab / Close Tab |
| `Ctrl+Shift+T` | Re-open closed tab |
| `Ctrl+Shift+N` | New Incognito Window |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Next / Previous Tab |
| `Ctrl+L` | Address bar |
| `Ctrl+D` | Bookmark Current Tab |
| `Ctrl+Shift+B` | Show/Hide bookmarks bar |
| `Ctrl+Shift+O` | Open bookmarks |
| `Ctrl+H` / `Ctrl+J` | Browse history / downloads |
| `Shift+Esc` | Task Manager |
| `Ctrl+Shift+Delete` | Clear Browsing Data |
| `Ctrl+F` | Find text |
| `Ctrl+P` / `Ctrl+S` | Print / Save |
| `Ctrl+R` / `F5` | Refresh |
| `Alt+Left` / `Alt+Right` | Go back/forward |
| `Ctrl+=` / `Ctrl+-` / `Ctrl+0` | Zoom in/out/reset |
| `F11` | Toggle Fullscreen |
| `F12` / `Ctrl+Shift+I` | Developer Tools |

</details>

<details>
<summary><strong>Internal Pages (<code>qat://</code>)</strong></summary>

| URL | Description |
| --- | --- |
| `qat://settings` | AI services, privacy, ad filters, scam detection, interface and update settings. |
| `qat://history` | Search, remove and export browser history. |
| `qat://downloads` | Manage downloads and check malware analysis results. |
| `qat://passwords` | View, add and export passwords. Generate new passwords too. |
| `qat://bookmarks` | Manage bookmark groups and import from Chrome and Netscape HTML. |
| `qat://extensions` | Import from Chrome and add (unpacked) add-ons. |
| `qat://safety` | Check stored site safety assessments. |
| `qat://tasks` | View CPU and memory usage for processes. |
| `qat://clear-data` | Remove browsing information for specified categories and periods. |
| `qat://incognito` | Entry point for in-memory &lsquo;Incognito&rsquo; browsing sessions. |

</details>

<details>
<summary><strong>Architecture</strong></summary>

```text
src/
  main.js                 Window lifecycle, tabs, split view, shortcuts, IPC, auto-updater
  ai.js, agent.js,        Provider config, streaming chat, on-page automation tools,
  agent-overlay.js,       cursor overlay, and sandboxed background search/fetch
  web.js
  site.js, scam-model.js, Site info/TLS inspection, offline scam classifier, static
  pe-scanner.js           PE/script malware scanner
  block.js, privacy.js,   Ghostery adblocker worker, anti-fingerprinting, cookie policy,
  cookie-policy.js,       and per-site permissions
  permissions.js
  downloads.js,           Download manager, keychain-backed passwords, bookmarks,
  passwords.js, gist.js,  GitHub Gist sync, history, Chrome extensions, Reader Mode,
  bookmarks.js, ...       and page translation
  ui/                     Adaptive glass toolbar, vertical tabs, command palette,
                          AI sidebar, and Quick Ask overlay
  pages/                  Built-in qat:// pages
test/                     Automated unit and contract tests
```

</details>

---

## Notes

- Primarily developed and tested for Windows. Some features (such as the native Certificate Viewer and Windows specific installation and portable versions) are Windows-only.
- Whilst automated scam and download analysis help to enhance security, they do not provide absolute security. Exercise care when accessing and downloading from unknown sites and files.

## License

Qat is **source available** &ndash; not open source. You may view and use Qat for personal, non-commercial purposes. To re-distribute, re-brand or embed Qat (or parts thereof) into other applications, you must obtain prior written approval. For full license information see [`LICENSE`](./LICENSE).
