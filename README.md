# Folder Archive · Blinko plugin

Browse and archive Blinko notes in freely named folders. Folder tree, batch move, in-folder search — and editing always goes through **Blinko's native editor**.

- Plugin name (`name` in `plugin.json`): `blinko-folder-archive`
- Version: 1.0.0
- Repository: <https://github.com/jinghua1126/blinko-folder-archive>

## Features

- **Multi-level folder tree** — every level expands/collapses on its own; `+` creates a subfolder, `×` deletes it (notes fall back to *Unfiled*, nothing is deleted).
- **Folder lives on the note** — the path is stored in `metadata.folder` of each note, the folder list in the plugin config, so both survive Blinko backup/upgrade.
- **Batch move** — select several notes and move them to a target folder, or create one and move them in.
- **Create in place** — new flash / note / todo in the current folder, opening the native editor right away.
- **Search** — matches note body and tag names; searching inside a folder includes its subfolders; hits are highlighted with a context snippet.
- **Native editing** — "Edit" or double-click opens Blinko's own editor; closing it (save or ×) returns to the folder at the same position.
- **Read-only preview** — Markdown and images rendered at the same size as native cards (180×180, 100×100 on mobile).
- **Follows the host** — light/dark theme, sidebar highlight and mobile single-column layout reuse Blinko's own styles; no extra colors introduced.

## Installation

### From GitHub (official entry)

1. Blinko → **Settings → Plugin Settings**.
2. Open the **Marketplace / All Plugins** tab and click **Install from GitHub**.
3. Enter `https://github.com/jinghua1126/blinko-folder-archive` and install.

Blinko reads the tag of the repository's **latest release** as the version (`v1.0.0` → `1.0.0`) and downloads:

```
https://github.com/jinghua1126/blinko-folder-archive/releases/download/v1.0.0/release.zip
```

It extracts the archive into `.blinko/plugins/blinko-folder-archive/` and loads `index.js` from there. The repository therefore has to be **public** and must have that release (this repo's GitHub Actions creates it).

### From the marketplace

After the submission to [blinko-plugin-marketplace](https://github.com/blinko-space/blinko-plugin-marketplace) is approved, the plugin can be installed from the marketplace list.

### After installing

Reload the page (plugin code is cached per module) — a **Folders** entry appears in the sidebar.

## Usage

- Open **Folders** from the sidebar.
- Create a folder in the input at the bottom (`Work/ProjectA` creates nested levels directly).
- File existing notes: the `⋯` button or right-click → **Move to folder…**; or tick several notes and use **Batch move…**.
- Click a note row for the read-only preview; **Edit** or double-click opens the native editor.

Data layout: the folder path is written into each note's `metadata.folder`; the folder list lives in the plugin config under `folders`. Uninstalling the plugin never deletes notes — they simply lose their folder and show up under *Unfiled*.

## Known limitations

- Whether the native editor is already open is detected heuristically from host DOM signals (`z-[2001]` layer, HeroUI `role="dialog"`, `.vditor`, …). A major host redesign or heavy custom CSS could make the return timing inaccurate.
- The note context menu is drawn by the plugin (it mirrors the native actions: edit / select / pin / archive / convert / move / trash). **Items registered by other plugins cannot be merged into it** — the host exposes no menu extension point.
- Search filters in memory after loading notes (200 per page at startup), so the first open is slower with very large note counts.
- There is no fullscreen button on mobile: that is the native editor's responsive design (`min-width: 768px`), not a missing feature.

## Development & release

```bash
npm run build      # validates plugin.json + source metadata, writes release/index.js
```

Publishing uses the official path (same as the template's `bun release:publish`):

```bash
npx blinko-cli release plugin     # requires GitHub CLI (gh) installed and logged in
```

It zips `release/` into `release.zip`, creates the `v<version>` GitHub release, and opens a marketplace submission issue.

This repo also ships a GitHub Actions workflow (`.github/workflows/release.yml`): pushing to `main` or pushing a `v*` tag creates the release and uploads `release.zip` automatically when that version has not been released yet — no local `gh` login needed.

Keep the version in sync in three places (the build checks it):

- `version` in `plugin.json`
- `version` in `package.json` (recommended)
- the plugin class `version` in `index.js`

## License

No license specified yet. Until a LICENSE file is added, all rights are reserved (the repository is publicly readable, which is not a grant to redistribute).
