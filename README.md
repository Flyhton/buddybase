# BuddyBase Client

Open-source **MIT** Windows/Web client for [BuddyBase](https://buddy-base.de). Tauri v2 + React + TypeScript. No server code, no secrets.

![BuddyBase Desktop – Squad-Chat](docs/screenshots/desktop-squad-chat.jpg)
![BuddyBase Desktop – Voice-Lounge](docs/screenshots/desktop-voice-lounge.jpg)
![BuddyBase Desktop – Zeitlimit-Pause](docs/screenshots/desktop-zeitlimit-pause.jpg)
![BuddyBase Desktop – Eltern-Übersicht](docs/screenshots/desktop-eltern-uebersicht.jpg)
![BuddyBase Web-Dashboard](docs/screenshots/web-dashboard.jpg)

- `apps/client`: real Windows NSIS installer `BuddyBase_<version>_x64-setup.exe`
- `apps/www`: public BuddyBase webpage + latest-client download
- `packages/shared`: local API/schema types shared inside this client repo
- default server `https://buddy-base.de`; NSIS `BuddyBase-Server` page + runtime setting for self-hosted servers
- Server software is separate: `https://github.com/Flyhton/buddybase-server`

```bash
corepack pnpm install --allow-build=esbuild
corepack pnpm test
corepack pnpm -r build
corepack pnpm --filter @kidsplace/client tauri:build
```

Release `.github/workflows/release-windows.yml` tag `v*.*.*`; optional GitHub secrets `TAURI_SIGNING_*`; no secrets in repo. Server-only code belongs in `buddybase-server`.
