<div align="center">

# Doc Viewer

A desktop viewer for PDF, HWP, Word, Excel and PowerPoint files. Works offline on Windows, macOS and Linux.

[![Release](https://img.shields.io/github/v/release/jwgung/doc-viewer?label=download&sort=semver)](https://github.com/jwgung/doc-viewer/releases/latest)
[![Platforms](https://img.shields.io/badge/platforms-Windows%20%7C%20macOS%20%7C%20Linux-blue)](#download)
[![CI](https://github.com/jwgung/doc-viewer/actions/workflows/ci.yml/badge.svg)](https://github.com/jwgung/doc-viewer/actions/workflows/ci.yml)

**English** · [한국어](README.ko.md)

<img src="docs/screenshots/en/main.png" alt="Doc Viewer with a folder explorer and document tabs" width="860">

</div>

Doc Viewer opens documents without Office or Hangul installed. Documents are rendered inside the app and are not uploaded anywhere. There is no account and no data collection.

Website: https://jwgung.github.io/doc-viewer/

## Features

- **Formats:** PDF, HWP/HWPX, DOC/DOCX, XLS/XLSX/CSV, PPT/PPTX, Markdown, plain text and images. Files with the wrong extension are detected by content.
- **Folders and tabs:** open a folder from the **Open** menu (select its name in the sidebar to switch folders), pick documents in the sidebar and keep several open in tabs. Rename or delete files from the sidebar.
- **Find in folder:** search the text of every document in the folder (PDF, HWP, Word, Excel, PowerPoint, text) at once; click a result to open it there.
- **Split view:** drag a tab or a file to the edge of a document to split the window, up to four panes. Turn on **Scroll split panes together** (link button) to compare two versions page by page.
- **Favorites and recent:** documents you open are listed in the **Favorites & recent** tab of the sidebar, even without a folder. Star the ones you use often. **Open file** (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>O</kbd>) opens single files without opening their folder.
- **Session restore:** open tabs, page, zoom and split layout come back when you restart. <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>T</kbd> reopens a closed tab. A tab can be duplicated to view two parts of one document.
- **Slide show:** play PPT/PPTX full screen (<kbd>F5</kbd>, or <kbd>Shift</kbd>+<kbd>F5</kbd> from the current slide). Click animations appear one step at a time.
- **Video in slides:** video and audio embedded in PPTX files play on the slide.
- **Contents panel:** the contents button opens a panel beside the document (PDF bookmarks, HWP outline, Word headings, slide titles, Markdown headings). It stays open while you read, marks the current section, and opens again for the next document.
- **Light and dark theme**, following the system setting.

<div align="center">
<img src="docs/screenshots/en/split-drag.gif" alt="Dragging a tab and a file to split the window" width="860">
<br><sub>Drag a tab or a file to an edge to split the window.</sub>
</div>

## Download

Get the latest version from **[Releases](https://github.com/jwgung/doc-viewer/releases/latest)**.

| OS | File | First launch |
|---|---|---|
| **Windows** 10 / 11 | `…-windows-setup.exe` (or `…-windows.msi`) | The app is not code-signed yet. If SmartScreen appears, click **More info → Run anyway**. |
| **macOS** (Apple silicon & Intel) | `…-macos.dmg` | Not notarized yet. Right-click the app → **Open**, or allow it in *System Settings → Privacy & Security*. |
| **Linux** (Ubuntu 22.04+ and similar) | `…-linux-amd64.deb` or `…-linux-amd64.AppImage` | For the AppImage, make it executable (`chmod +x`) and run it. |

> [!NOTE]
> On older Windows 10 without WebView2, the installer downloads it once.
> Documents are opened offline. The app goes online only to check GitHub for a new version, when it starts and when you choose **Check for updates** in the **More** (⋯) menu at the top right; if there is one, it offers **Update now**, which downloads, verifies and installs it. Without a connection the startup check is skipped quietly. Updates work for the Windows installers, macOS and the AppImage; for the `.deb`, download the new version yourself.
> The macOS and Linux builds are new; please [open an issue](https://github.com/jwgung/doc-viewer/issues) if something looks wrong.

## Supported formats

| Kind | Extensions |
|---|---|
| PDF | `pdf` |
| Hangul (HWP) | `hwp`, `hwpx`, `hwt` |
| Word | `doc`, `docx`, `docm`, `dot`, `dotx`, `dotm` |
| Excel | `xls`, `xlsx`, `xlsm`, `xlt`, `xltx`, `xltm`, `csv`, `tsv` |
| PowerPoint | `ppt`, `pptx`, `pptm`, `pps`, `ppsx`, `pot`, `potx` |
| Text & data | `md`, `txt`, `log`, `json`, `xml`, `toml`, `yaml`, and other text files (config, source code, subtitles, diffs) |
| Images | `png`, `jpg`, `jpeg`, `gif`, `webp`, `bmp`, `svg`, `ico` (desktop only for now) |

Files with a wrong or missing extension are recognized by their content. Password-protected Office files ask for the password.

## More screenshots

<table>
<tr>
<td width="50%"><img src="docs/screenshots/en/split.jpg" alt="Four documents in a 2×2 split"><br><sub>PDF, slides, HWP and a spreadsheet side by side</sub></td>
<td width="50%"><img src="docs/screenshots/en/dark.png" alt="Dark theme with a Hangul document"><br><sub>Dark theme with a Hangul (HWP) document</sub></td>
</tr>
<tr>
<td colspan="2"><img src="docs/screenshots/en/slides.jpg" alt="PowerPoint slide in page view"><br><sub>Slides, one page at a time (the mouse wheel flips pages)</sub></td>
</tr>
</table>

## Keyboard & mouse

| Action | Shortcut |
|---|---|
| Open folder / open file | <kbd>Ctrl</kbd>+<kbd>O</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>O</kbd> |
| Close tab / reopen closed tab | <kbd>Ctrl</kbd>+<kbd>W</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>T</kbd> |
| Next / previous tab | <kbd>Ctrl</kbd>+<kbd>Tab</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Tab</kbd> |
| Split right | <kbd>Ctrl</kbd>+<kbd>\\</kbd> (or drag a tab to an edge) |
| Duplicate tab | Right-click a tab → **Duplicate tab**, or drag with <kbd>Ctrl</kbd> (<kbd>Option</kbd> on macOS) |
| Zoom | <kbd>Ctrl</kbd>+wheel, touchpad pinch, <kbd>Ctrl</kbd>+<kbd>=</kbd> / <kbd>Ctrl</kbd>+<kbd>-</kbd>, reset with <kbd>Ctrl</kbd>+<kbd>0</kbd> |
| Find / print | <kbd>Ctrl</kbd>+<kbd>F</kbd> / <kbd>Ctrl</kbd>+<kbd>P</kbd> |
| Find in folder | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd> |
| Slide show (from start / from this slide) | <kbd>F5</kbd> / <kbd>Shift</kbd>+<kbd>F5</kbd>; next <kbd>→</kbd>, <kbd>Space</kbd> or click; previous <kbd>←</kbd>; exit <kbd>Esc</kbd> |
| Rename / move to trash (sidebar) | <kbd>F2</kbd> / <kbd>Del</kbd> |

On macOS, use <kbd>⌘</kbd> instead of <kbd>Ctrl</kbd> for most shortcuts. Switching tabs stays <kbd>Ctrl</kbd>+<kbd>Tab</kbd>, and wheel zoom stays <kbd>Ctrl</kbd>+wheel (trackpad pinch also works).

## FAQ

**Do my documents get uploaded anywhere?**
No. Doc Viewer has no server. Files are read from your disk and rendered inside the app.

**Can I edit documents?**
No. It is a viewer only.

**Some layouts look slightly different from Office/Hangul.**
Rendering uses open-source engines, so complex documents may look slightly different. Fonts embedded in documents are not used yet; your system fonts are used instead. Issues with sample files are welcome.

**Is there a mobile version?**
An Android version lives in a separate repository.

## Build from source

Requirements: Node.js 24, pnpm 10, Rust (stable). On Linux also `libwebkit2gtk-4.1-dev librsvg2-dev patchelf`.

```bash
pnpm --dir web install
pnpm --dir desktop install
cd desktop
pnpm tauri dev      # run in development
pnpm tauri build    # build installers for your OS
```

Renderer tests (Node and Playwright Chromium; run `pnpm --dir web exec playwright install chromium` once): `pnpm --dir web test`, or name files: `pnpm --dir web test sheet-zoom`. Desktop shell tests: `pnpm --dir desktop build:front`, then `pnpm --dir desktop test`. CI runs all of them on every pull request.

Project layout:

- `web/`: the document renderer (pdf.js, rhwp, a patched copy of web-ppt, and more), shared with the Android app. This repository is the source; changes merged into `dev` are synced to the Android repository by a pull request (`.github/workflows/sync-web.yml`).
- `desktop/`: the [Tauri](https://tauri.app) shell: tabs, folder explorer and split view in `desktop/src/`; file access, format detection and the local `doc` scheme in `desktop/src-tauri/`.
- Releases: pushing a `v*` tag builds Windows, macOS and Linux installers and attaches them to a GitHub Release, together with signed update files and `latest.json`, which the app reads to offer updates.

## Acknowledgements

Built with open-source projects including [pdf.js](https://github.com/mozilla/pdf.js), [rhwp](https://github.com/edwardkim/rhwp), [web-ppt](https://github.com/unStone/web-ppt) and [Tauri](https://tauri.app). Third-party licenses are bundled with the app; see [NOTICE.md](NOTICE.md).

This product was developed with reference to the HWP document format specification published by Hancom Inc.
