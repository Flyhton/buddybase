import { useEffect, useState } from 'react';
import { Modal } from './Modal';
import { useToast } from './Toast';

const GROUPS = [
  {
    title: 'Zählt',
    icon: 'check_circle',
    tone: 'teal',
    items: ['Voice, solange das Kind verbunden ist', 'Aktiver Chat (senden, tippen, scrollen)'],
  },
  {
    title: 'Zählt nicht',
    icon: 'pause_circle',
    tone: 'neutral',
    items: ['Freunde-Liste, Profil, Avatar, Einstellungen', 'App offen, aber keine Interaktion', 'Tray, minimiert, Sperrbildschirm'],
  },
  {
    title: 'Gesperrt',
    icon: 'lock',
    tone: 'coral',
    items: ['Pause', 'Außerhalb des App-Zeitfensters'],
  },
] as const;

export function SocialTimeInfoModal({
  open, onClose, chatTimeEnabled, onToggleChat, busy,
}: { open: boolean; onClose: () => void; chatTimeEnabled: boolean; onToggleChat: (next: boolean) => Promise<void>; busy: boolean }) {
  const [enabled, setEnabled] = useState(chatTimeEnabled);
  const [saving, setSaving] = useState(false);
  const { showToast } = useToast();

  useEffect(() => {
    if (open) setEnabled(chatTimeEnabled);
  }, [open, chatTimeEnabled]);

  const toggle = async () => {
    const next = !enabled;
    setSaving(true);
    try {
      await onToggleChat(next);
      setEnabled(next);
      showToast({ kind: 'success', title: 'Gespeichert', message: next ? 'Textchat zählt zur Spielzeit.' : 'Nur Voice verbraucht Zeit.' });
    } catch (err) {
      showToast({ kind: 'error', title: 'Speichern fehlgeschlagen', message: err instanceof Error ? err.message : 'Bitte versuchen Sie es erneut.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Was zählt zur Spielzeit?"
      icon="schedule"
      iconTone="teal"
      footer={
        <button
          type="button"
          className="px-6 py-2.5 rounded-xl bg-primary-container text-on-primary font-label-lg text-label-lg shadow-[0_4px_0_#006b5f] hover:bg-primary active:translate-y-[3px] active:shadow-none transition-all"
          onClick={onClose}
        >
          Fertig
        </button>
      }
    >
      <div className="space-y-5">
        {GROUPS.map((group) => (
          <div key={group.title} className="flex items-start gap-3">
            <span className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
              group.tone === 'teal' ? 'bg-primary-fixed text-primary' : group.tone === 'coral' ? 'bg-secondary-fixed text-secondary' : 'bg-surface-container text-on-surface-variant'
            }`}>
              <span className="material-symbols-outlined text-[20px]" style={{ fontVariationSettings: "'FILL' 1" }}>{group.icon}</span>
            </span>
            <div>
              <h3 className="font-title-md text-title-md text-on-surface mb-1">{group.title}</h3>
              <ul className="space-y-1 font-body-md text-body-md text-on-surface-variant">
                {group.items.map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <span className={`mt-2 w-1.5 h-1.5 rounded-full shrink-0 ${group.tone === 'teal' ? 'bg-primary' : group.tone === 'coral' ? 'bg-secondary-container' : 'bg-outline'}`} />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ))}
        <div className="bg-surface-container-low border border-outline-variant rounded-xl p-4 flex items-center justify-between gap-4">
          <div>
            <label className="block font-title-md text-title-md text-on-surface" htmlFor="social-time-chat-toggle">Textchat zählt zur Spielzeit</label>
            <p className="font-body-md text-body-md text-on-surface-variant">Aus = nur Voice verbraucht Zeit.</p>
          </div>
          <button
            id="social-time-chat-toggle"
            type="button"
            role="switch"
            aria-checked={enabled}
            disabled={saving || busy}
            onClick={() => void toggle()}
            className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${enabled ? 'bg-primary-container' : 'bg-outline-variant'}`}
          >
            <span className={`inline-block h-5 w-5 transform rounded-full bg-surface-container-lowest shadow transition-transform ${enabled ? 'translate-x-6' : 'translate-x-1'}`} />
          </button>
        </div>
        <p className="font-label-sm text-label-sm text-on-surface-variant leading-relaxed">
          Nach Verbrauch wird die App gesperrt. Bonuszeit bleibt vollständig nutzbar.
        </p>
      </div>
    </Modal>
  );
}
