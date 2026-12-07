# BuddyBase Admin (`apps/admin`)

Internes Betreiber-Panel für den BuddyBase-Server. **Nicht** für Familien oder
Eltern – Familien verwalten sich ausschließlich über das Eltern-Dashboard.

## Zweck

- Server-Statistiken, Traffic, CPU/Disk, Envelope-Queue, Voice-/TURN-Status
- Familien- und Kontenübersicht (nur Metadaten, keine Chat-Inhalte)
- Support-Aktionen wie Login entsperren, E-Mail-Verifikation erneut senden,
  Kopplungscode neu erzeugen, Geräte widerrufen, Familie pausieren, Bonuszeit setzen
- Betriebsmeldungen für Wartung, Sicherheit und Störung anlegen und verwalten
- Audit-Trail und 2FA-Pflicht für Admin-Konten

## Entwicklung

```bash
corepack pnpm --filter @kidsplace/admin dev
corepack pnpm --filter @kidsplace/admin build
```

## Deployment

Der Build landet in `apps/admin/dist` und wird produktiv unter `/admin`
ausgeliefert. Die API liegt unter `/api/admin/*`; Admin-Sessions sind von
Familien-Sessions getrennt.

## Sicherheit

- Pflicht-2FA (TOTP) für Admin-Konten
- optional `ADMIN_ALLOWED_IPS`
- jede Aktion wird auditiert
- keine Einsicht in private Chat- oder Voice-Inhalte
- kein Impersonation in Kinderkonten

Die interne Admin-Dokumentation wird lokal gepflegt und ist nicht Teil des
öffentlichen Repos.
