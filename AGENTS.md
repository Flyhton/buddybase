# AGENTS.md – BuddyBase (BuddyBase CI)

Dieses Repository enthält **BuddyBase**, einen zentral betriebenen, Discord-ähnlichen Chat- und Voice-Dienst für Kinder mit Eltern-Dashboard und Tauri-v2-Client. Die laufende Projektdokumentation liegt in `PROJEKT.md`, das vollständige visuelle Design-System in `DESIGN_SYSTEM.md`.

---

## 1. Projektstruktur & Tech-Stack
* **Monorepo (`corepack pnpm` 12.23.0):**
  * `apps/server` – Fastify 5 + TypeScript + `@fastify/websocket`, Drizzle ORM (PostgreSQL 17), Redis 7 (`ioredis`), LiveKit Token- & Enforcement-Service (`src/enforcement.ts`).
  * `apps/web` – Eltern-Dashboard (React 19 + Vite 7, Port `:5173`).
  * `apps/client` – Kinder- & Adult-Client (React 19 + Vite 7 + Tauri v2, Port `:5174`, Windows-Build & Tray/Hotkeys/Updater).
  * `packages/shared` – Gemeinsame Zod-4-Schemas und Typen.
* **Wichtiger Hinweis:** Eine eventuelle v1-Codebasis daneben ist veraltet und nicht Teil von v2.

---

## 2. Verbindliche Architektur- & Sicherheitsregeln
1. **Server-Authoritative Policy:** Alle sicherheitsrelevanten Regeln (Freundschaftsfreigaben, Raummitgliedschaften, Zeitlimits, Zeitfenster, Sperrungen) werden **ausschließlich serverseitig** entschieden und durchgesetzt. Der Client darf niemals lokal Regeln umgehen oder freischalten.
2. **Freundschafts-Workflow:** `pending_child` → Kind bestätigt → `pending_parents` → **beide** Elternteile bestätigen → `approved` (erst dann entsteht der DM-Raum und Chat/Voice sind freigeschaltet). `adult` ↔ `adult` ist direkt `approved`; `child` ↔ `adult` ist verboten (`INVALID_TARGET`).
3. **Zeitlimit-Durchsetzung:** Redis-Tracking (`live:{connectionId}`, `usage:{accountId}:{YYYY-MM-DD}`), Heartbeat alle 15 s, Enforcement alle 10 s. Bei `usage:warning` (5 Min. vorher) Warnbanner anzeigen; bei `usage:ended` (WS-Code `4403`, LiveKit-`removeParticipant`) sofort Voice trennen und Sperrbildschirm zeigen.
4. **Schema- & Validierungs-Disziplin:** API-Contracts und Payloads immer über `packages/shared` (Zod 4) abgleichen. Datenbankänderungen in `apps/server/src/db/schema.ts` vornehmen und per `drizzle-kit generate` migrieren.

---

## 3. Design System & Corporate Identity (`DESIGN_SYSTEM.md`)
Halte dich bei allen UI-, Styling-, Icon- und Copy-Änderungen strikt an `DESIGN_SYSTEM.md`:
* **Visuelle Identität ("BuddyBase" / Digital Base & Comms):** Taktile, moderne Gaming-/Base-Optik mit abgerundeten Sprechblasen-, Mikrofon- und Base-Motiven – spielerisch und auf Augenhöhe mit Kindern (Minecraft/WoW-Zielgruppe), niemals kindisch oder überladen.
* **Markenfarben:**
  * Primary (`Base Teal`): `#00B4A2` (Highlight `#1ED6C3`, Shadow `#00897B`)
  * Secondary (`Buddy Coral` – Voice/Mic/Alerts): `#FF6B5B`
  * Accent (`Electric Volt` – Warnungen/Warteraum): `#FFD166`
* **Dual-Mode-Trennung:**
  * `apps/client` (`[data-theme="kids"]`): **Dark Mode** (`#12161F` Canvas, `#1A202C` Sidebar, `#232B3A` Cards), taktile 3D-Push-Buttons, `Fredoka` für Überschriften, `Nunito` für Chat/UI, `JetBrains Mono` für Timer/Codes. Responsive Sidebar-Collapse (`☰`) unter `820px`. Im `adult`-Modus cleanes Badge und zurückhaltende Darstellung ohne Kinder-Optik.
  * `apps/web` (`[data-theme="parent"]`): **Light Mode** (`#F4F7FA` Canvas, `#FFFFFF` Cards, `#E2E8F0` Borders) für Zeitlimits, Wochenfenster und Freundschafts-Freigaben.
* **Keine Dark Patterns:** Keine Infinite-Scroll-Feeds, Streak-Mechaniken oder künstlicher Zeitdruck.

---

## 4. Befehle für Build, Test & Entwicklung
Nutze in diesem Repository immer `corepack pnpm` (kein globales `pnpm` voraussetzen):
* Build alle Pakete: `corepack pnpm -r build`
* Unit- & E2E-Tests (in-process): `corepack pnpm test`
* Live-E2E gegen laufende Services (Postgres/Redis/LiveKit): `corepack pnpm test:live`
* Dev-Server starten: `corepack pnpm dev:server` (`:3001`), `corepack pnpm dev:web` (`:5173`), `corepack pnpm dev:client` (`:5174`)

---

## 5. Arbeitsweise für OpenCode
* Prüfe vor Änderungen an Endpunkten oder Events immer `packages/shared`, `apps/server/src/app.ts` und `PROJEKT.md`.
* Ergänze bei abgeschlossenen größeren Etappen oder Architekturentscheidungen den aktuellen Stand in `PROJEKT.md`.
* Führe nach Code-Änderungen `corepack pnpm -r build` und `corepack pnpm test` aus, um Regressionsfreiheit sicherzustellen.