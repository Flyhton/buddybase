# BuddyBase Client (apps/client)

Open-source React + Vite client for **BuddyBase**, a child-safe chat & voice app. It is one UI codebase for browser use and for **Tauri v2** on Windows (and future mobile). The client is only a access point; **all security rules are enforced server-side** (`apps/server`).

## Development

This package lives inside the BuddyBase monorepo (`kidsplace-v2`). Use Corepack:

```bash
cd kidsplace-v2
corepack pnpm install --allow-build=esbuild
corepack pnpm --filter @kidsplace/client dev        # http://localhost:5174
corepack pnpm --filter @kidsplace/client build
corepack pnpm --filter @kidsplace/client test
```

## Desktop (Tauri v2)

Requires Rust stable. Windows additionally needs Visual Studio C++ Build Tools + WebView2.

```bash
corepack pnpm --filter @kidsplace/client tauri:dev
corepack pnpm --filter @kidsplace/client tauri:build
```

## Auto-update (signed Windows releases)

- `@tauri-apps/plugin-updater` + `@tauri-apps/plugin-process`.
- `scripts/prepare-tauri-config.mjs` writes `src-tauri/tauri.conf.json` from `tauri.conf.template.json`, replacing `__UPDATER_ENDPOINT__` / `__UPDATER_PUBKEY__`.
- Default GitHub endpoint: `https://github.com/<OWNER>/<REPO>/releases/latest/download/latest.json`, override with `UPDATER_ENDPOINT`.
- `scripts/create-latest-json.mjs` creates `latest.json` (`windows-x86_64`, signature, URL).
- CI workflow: `.github/workflows/release-windows.yml` in the monorepo root; trigger `v*.*.*`.
- Secrets: `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, `TAURI_SIGNING_PUBLIC_KEY`.
- Key generation: `npx @tauri-apps/cli signer generate -w .tauri/buddybase.key`. Never commit keys.

## Design

Follows `DESIGN_SYSTEM.md`: BuddyBase colors (`#00B4A2`, `#FF6B5B`, `#FFD166`), kids dark mode (`data-theme="kids"`, `#12161F` canvas, `#1A202C` sidebar, `#232B3A` cards), adult mode without childish chrome, `Fredoka`/`Nunito`/`JetBrains Mono`, tactile 3D buttons, responsive sidebar under 820px, no dark patterns.

## Server address

Default server is **`https://buddy-base.de`**. Build with `VITE_API_URL=https://buddy-base.de` or override at runtime; in the Windows installer, parents can enter a different server on the **BuddyBase-Server** page. In the app, open **Einstellungen → Server-Adresse**. Runtime settings are stored locally (`buddybase.serverUrl` + Tauri `server-url.txt`) and take precedence over the build default.

## License

MIT (see `LICENSE`).
