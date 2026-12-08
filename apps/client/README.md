# BuddyBase Client (`apps/client`)

Open-source React + Vite client for **BuddyBase**, a child-safe chat and voice app. One UI codebase for browser use and for **Tauri v2** on Windows. The client is only an access point; **all security rules are enforced server-side** (`apps/server`).

## Current release

- **`v0.9.0`** – signed Windows installer (`BuddyBase_0.9.0_x64-setup.exe`), signature and `latest.json` for auto-update.
- Download: <https://buddy-base.de/download>
- Release: <https://github.com/Flyhton/buddybase/releases/tag/v0.9.0>
- Size: ca. 4,6 MB
- SHA-256: `27A9D48E54088C940CE2B839DE752F0255B92C790F67FA416123D7ABA3EA9BD1`

## Features

- Private friends, family rooms and DMs with two-parent approval.
- Friend invitations via link, WhatsApp or email; the invited child can preview, accept or decline, and both parent households still approve.
- E2EE text chat and E2EE voice with PTT, VAD and waiting rooms.
- Social-time model: only voice and active chat count; friends list, profile and settings are free. Parents can disable chat time per child.
- Game-time detection for a curated list of Windows games: the child and parents see minutes per game and day. Only game ID and minutes leave the device.
- Time-status pill: “Zeit läuft · Voice”, “Zeit läuft · Chat” or “Zeit pausiert”.
- Responsive modals and bottom sheets, calm empty/loading/error states and toasts.
- Read-only system notices in the info channel: maintenance, security and incident banners filtered by audience (all/parents/children), with automatic expiry.
- Auto-update, tray, single-instance, optional autostart and global push-to-talk.

## Security model

- **E2EE chat:** X3DH, Double Ratchet and Sender Keys for 1:1 DMs and family/group rooms.
- **E2EE voice:** ephemeral LiveKit room keys, HKDF epoch ratchet, key rotation on participant leave and every 15 minutes.
- **Rust key isolation:** private identity, sender and voice keys are created and used in the Rust backend. The WebView receives ciphertext and derived media keys only.
- **DPAPI at rest:** device keys and the local message history are encrypted with Windows DPAPI.
- **Trust check:** `sendEncrypted` fails closed if a contact's identity key changed and surfaces the trust warning.
- **Auth:** Ed25519-signed access tokens, rotating refresh tokens, device challenge/response, reuse detection and session revocation.

The server never receives plaintext chat content or voice keys.

## Development

This package lives inside the BuddyBase monorepo (`kidsplace-v2`). Use Corepack:

```bash
cd kidsplace-v2
corepack pnpm install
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

The client is currently **Windows-first**. A native mobile app is not part of this repository.

## Auto-update (signed Windows releases)

- `@tauri-apps/plugin-updater` + `@tauri-apps/plugin-process`.
- `scripts/prepare-tauri-config.mjs` writes `src-tauri/tauri.conf.json` from `tauri.conf.template.json`, replacing `__UPDATER_ENDPOINT__` / `__UPDATER_PUBKEY__`.
- Default GitHub endpoint: `https://github.com/<OWNER>/<REPO>/releases/latest/download/latest.json`, override with `UPDATER_ENDPOINT`.
- `scripts/create-latest-json.mjs` creates `latest.json` (`windows-x86_64`, signature, URL).
- CI workflow: [`.github/workflows/release-windows.yml`](../../.github/workflows/release-windows.yml); trigger `v*.*.*`.
- Secrets: `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, `TAURI_SIGNING_PUBLIC_KEY`.
- Key generation: `npx @tauri-apps/cli signer generate -w .tauri/buddybase.key`. Never commit keys.

## Design

Follows the BuddyBase design system: BuddyBase colors (`#00B4A2`, `#FF6B5B`, `#FFD166`), kids dark mode (`data-theme="kids"`, `#12161F` canvas, `#1A202C` sidebar, `#232B3A` cards), adult mode without childish chrome, `Fredoka`/`Nunito`/`JetBrains Mono`, tactile 3D buttons, responsive sidebar under 820px, no dark patterns.

## Server address

Default server is **`https://buddy-base.de`**. Build with `VITE_API_URL=https://buddy-base.de` or override at runtime; in the Windows installer, parents can enter a different server on the **BuddyBase-Server** page. In the app, open **Einstellungen → Server-Adresse**. Runtime settings are stored locally (`buddybase.serverUrl` + Tauri `server-url.txt`) and take precedence over the build default.

## Documentation

- [`CHANGELOG.md`](CHANGELOG.md) – version history and release notes.
- Interne Windows-/Publishing-Dokumentation wird lokal gepflegt und ist nicht Teil des öffentlichen Repos.

## License

MIT (see [`LICENSE`](LICENSE)).
