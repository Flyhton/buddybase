# BuddyBase Client auf GitHub veröffentlichen

`apps/client` ist Open-Source (MIT, `LICENSE`) und GitHub-ready. Im aktuellen Agent-Umfeld ist `gh` nicht installiert und es ist kein GitHub-Remote/Token gesetzt; deshalb wurde noch **nichts gepusht**.

## Für das ganze BuddyBase-Monorepo

```bash
cd kidsplace-v2
git init
git add .
git commit -m "BuddyBase client + monorepo"
git remote add origin https://github.com/<OWNER>/<REPO>.git
git push -u origin main
```

`apps/client` liegt dann unter `apps/client` im Repo. Setze in `apps/client/package.json` `repository.url` auf deine reale URL.

## Nur den Client als eigenes Repo veröffentlichen

Da `apps/client` auf `@kidsplace/shared` (`workspace:*`) verweist, sollte der Client mit `packages/shared` (und die `@kidsplace/*`-Imports) veröffentlicht werden oder der Shared-Code eingespeist werden. Für ein reines Standalone-Package müsste `@kidsplace/shared` durch ein veröffentlichtes Paket oder internes Vendoring ersetzt werden.

## Release-Workflow

`.github/workflows/release-windows.yml` liegt im Monorepo-Root und läuft auf `windows-latest` mit `corepack pnpm`, Rust, Tauri-Signing und `latest.json`.
