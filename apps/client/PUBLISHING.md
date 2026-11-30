# BuddyBase Client auf GitHub veröffentlichen

BuddyBase ist **Open Source (MIT)**. Der Client `apps/client` ist GitHub-ready. Server-Software ist ebenfalls Open Source und kann separat in `https://github.com/Flyhton/buddybase-server` gepflegt werden; **keine Secrets im Repo**.

## Repository

```bash
cd kidsplace-v2
git add .
git commit -m "BuddyBase"
git remote add origin git@github.com:Flyhton/buddybase.git   # oder eigenes Repo
git push -u origin main
```

`apps/client` kann im Monorepo bleiben oder als eigenes Client-Repo veröffentlicht werden. Bei einem Client-only-Repo `packages/shared` mitveröffentlichen oder `@kidsplace/shared` durch ein veröffentlichtes Paket/Vendoring ersetzen. Server-Repo: `https://github.com/Flyhton/buddybase-server`.

Setze `apps/client/package.json` `repository.url` auf deine reale URL.

## Server-Standard + Installer-Auswahl

- Default-Server: `https://buddy-base.de`
- Windows-NSIS-Installer zeigt die Seite **BuddyBase-Server** vor Finish; Eltern können einen anderen Server hinterlegen (`http://`/`https://`)
- gespeichert in `server-url.txt`, lokal; später Einstellungen → Server-Adresse
- optional Build-Time `VITE_API_URL`

## Release-Workflow

`.github/workflows/release-windows.yml` läuft auf `windows-latest` mit `corepack pnpm`, Rust, Tauri-Signing und `latest.json`. Trigger `v*.*.*`, z. B. `v0.1.0`. Artefakt NSIS `BuddyBase_<version>_x64-setup.exe` + `latest.json`; **keine Signing-Secrets im Repo**.

GitHub-Secrets: `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, `TAURI_SIGNING_PUBLIC_KEY`.
