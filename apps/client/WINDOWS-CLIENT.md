# BuddyBase Windows Client

This is the **real Windows client**, not `deploy/windows/BuddyBase-WebLauncher.exe`.

- Tauri v2 + React + TypeScript
- Windows installer `BuddyBase_<version>_x64-setup.exe` (NSIS)
- separate app process; can minimize to system tray; **close button hides to tray**; Quit is in tray menu
- **single-instance** re-focuses the existing window
- **NSIS installer page `BuddyBase-Server`**: parents keep the default `https://buddy-base.de` or add a different BuddyBase server; saved in `server-url.txt`, also changeable later under Einstellungen
- optional autostart (`tauri-plugin-autostart`, default off)
- signed auto-update (`tauri-plugin-updater` + `tauri-plugin-process`, GitHub `latest.json`)
- **global Push-to-Talk** `Ctrl+Shift+M` (`tauri-plugin-global-shortcut`)
- LiveKit WebRTC voice independent of browser/game window; **PTT/VAD + noise suppression**

## Voice over games

Works as background app while a game has focus. Requirements/limits:
- game must not block global shortcuts; fullscreen-exclusive may vary
- voice requires `LIVEKIT_*` on server and open `7880/7881` TCP + `7882/udp`
- **no Discord-style in-game overlay** in v1; UI is the app/tray

## Build on Windows

```powershell
rustup default stable
# Visual Studio C++ Build Tools + WebView2
corepack pnpm install --allow-build=esbuild
corepack pnpm --filter @kidsplace/client tauri:build
```

Artifact under `apps/client/src-tauri/target/release/bundle/nsis`.

## GitHub release

Use `.github/workflows/release-windows.yml`, secrets `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, `TAURI_SIGNING_PUBLIC_KEY`, tag `v0.1.0`.
