# BuddyBase – Design System & CI Specification

## 1. Product Context & Dual-World Architecture
**BuddyBase** is a centrally hosted, Discord-like text and voice communication service for kids (ages ~7–13, Minecraft / WoW / squad vibe) with an optional `adult` mode and a separate **Parent Dashboard** (`apps/web`, `:5173`), paired with a **Tauri v2** desktop/client app (`apps/client`, `:5174`, Windows / future mobile).

All policy, friendship approvals, room permissions, and screen-time enforcement are **server-authoritative** (Fastify 5 + PostgreSQL 17 + Redis 7 + LiveKit). The UI never decides rules locally; it reflects server state, WebSocket events (`usage:warning`, `usage:ended`, `voice:waiting`), and REST responses cleanly.

* **Visual Brand Direction ("BuddyBase" / Digital Base & Comms):**
  * Tactile, playful voxel- & gaming-inspired comms identity: rounded speech-bubble + voxel/base motifs, microphone & soundwave signifiers, high-contrast dark surfaces for chat/voice, and calm structured light surfaces for parent administration.
  * Tone for kids/squads: friendly, gamer-literate, clear, non-condescending.
  * Tone for parents: calm, transparent, trustworthy, structured.
  * Tone for `adult` mode: clean, direct, uncluttered (same reliable infrastructure without childish chrome).

---

## 2. Color Tokens (CSS Variables)

```css
:root {
  /* === BRAND CORE === */
  --kp-teal-400: #1ED6C3;        /* Highlight / Rim light / Active voice ring */
  --kp-teal-500: #00B4A2;        /* Primary Brand Color (Base Teal) */
  --kp-teal-600: #00897B;        /* Pressed state / 3D tactile base */
  --kp-teal-900: #0A3834;        /* Deep teal tint */

  --kp-coral-400: #FF8577;       /* Hover / Glow */
  --kp-coral-500: #FF6B5B;       /* Mic / Live voice / Alert / Leave-Mute accent (Buddy Coral) */
  --kp-coral-600: #E04F40;       /* Pressed state / 3D shadow */

  --kp-volt-400: #FFE082;        /* Highlight */
  --kp-volt-500: #FFD166;        /* Warning / Waiting room / Spotlight accent (Electric Volt) */
  --kp-volt-600: #E5B445;        /* Shadow depth */

  /* === CLIENT / CHAT & VOICE UI: DARK MODE === */
  --kp-dark-bg: #12161F;         /* Main app canvas */
  --kp-dark-surface: #1A202C;    /* Sidebar / Rooms & channels rail */
  --kp-dark-card: #232B3A;       /* Messages / Voice cards / Waiting room tiles */
  --kp-dark-border: #2F3A4F;     /* Subtle tactile borders */
  --kp-dark-text-primary: #F8FAFC;
  --kp-dark-text-secondary: #94A3B8;

  /* === PARENT DASHBOARD: LIGHT MODE === */
  --kp-light-bg: #F4F7FA;        /* Dashboard canvas */
  --kp-light-surface: #FFFFFF;   /* Cards & control panels */
  --kp-light-border: #E2E8F0;    /* Clean dividers */
  --kp-light-text-primary: #1E293B;
  --kp-light-text-secondary: #64748B;

  /* === SEMANTIC & RUNTIME STATES === */
  --kp-status-online: #22C55E;   /* Approved / Online / Healthy budget */
  --kp-status-speaking: #00B4A2; /* Active LiveKit voice / Speaking indicator */
  --kp-status-waiting: #FFD166;  /* Voice waiting room (`voice:waiting`) / Warning (`usage:warning`) */
  --kp-status-blocked: #FF6B5B;  /* Time ended (`usage:ended` / WS 4403) / Muted / Rejected */

  /* === TACTILE SHADOWS & ELEVATION === */
  --kp-shadow-tactile-teal: 0 4px 0 #00897B, 0 8px 20px rgba(0, 180, 162, 0.22);
  --kp-shadow-tactile-coral: 0 4px 0 #E04F40, 0 8px 20px rgba(255, 107, 91, 0.22);
  --kp-shadow-card-dark: 0 8px 24px rgba(0, 0, 0, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.06);
  --kp-shadow-card-light: 0 4px 16px rgba(15, 23, 42, 0.06);
}