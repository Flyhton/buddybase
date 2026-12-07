import { useEffect, useState, type FormEvent } from 'react';
import type { ChildProfile } from '@kidsplace/shared';
import { patch } from '../api';
import { Modal } from './Modal';
import { useToast } from './Toast';

export function RenameChildModal({
  open, child, onClose, onSaved,
}: { open: boolean; child: ChildProfile; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(child.displayName);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const { showToast } = useToast();

  useEffect(() => {
    if (open) {
      setName(child.displayName);
      setError('');
      setSaving(false);
    }
  }, [open, child.displayName]);

  const trimmed = name.trim();
  const valid = trimmed.length >= 2 && trimmed.length <= 40 && trimmed !== child.displayName;

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!valid || saving) return;
    setSaving(true);
    setError('');
    try {
      await patch(`/parent/children/${child.id}/profile`, { displayName: trimmed });
      showToast({ kind: 'success', title: 'Name gespeichert', message: `Der Anzeigename wurde auf „${trimmed}“ geändert.` });
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Speichern fehlgeschlagen – Bitte versuchen Sie es erneut.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={saving}
      title="Anzeigename ändern"
      footer={
        <>
          <button
            type="button"
            disabled={saving}
            className="px-5 py-2.5 rounded-xl bg-surface-container-lowest border border-outline-variant text-on-surface font-label-lg text-label-lg shadow-[0_3px_0_#bbcac6] hover:bg-surface-container-low active:translate-y-[2px] active:shadow-none transition-all disabled:opacity-50"
            onClick={onClose}
          >
            Abbrechen
          </button>
          <button
            type="submit"
            form="rename-child-form"
            disabled={!valid || saving}
            className="px-6 py-2.5 rounded-xl bg-primary-container text-on-primary font-label-lg text-label-lg shadow-[0_4px_0_#006b5f] hover:bg-primary active:translate-y-[3px] active:shadow-none transition-all disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {saving ? 'Speichert…' : 'Speichern'}
          </button>
        </>
      }
    >
      <form id="rename-child-form" onSubmit={submit} className="space-y-4">
        <p className="font-body-md text-body-md text-on-surface-variant">
          Aktuell: <span className="font-title-md text-title-md text-on-surface">{child.displayName}</span>
        </p>
        <div className="space-y-1.5">
          <label className="block font-label-lg text-label-lg text-on-surface" htmlFor="rename-child-input">
            Neuer Anzeigename
          </label>
          <input
            id="rename-child-input"
            autoFocus
            value={name}
            onChange={(event) => setName(event.target.value)}
            onFocus={(event) => event.currentTarget.select()}
            maxLength={40}
            className={`w-full h-12 px-3.5 rounded-xl bg-surface-container-lowest border text-on-surface font-body-lg text-body-lg outline-none transition-all ${error ? 'border-secondary-container focus:ring-2 focus:ring-secondary-container/20' : 'border-outline-variant focus:border-primary-container focus:ring-2 focus:ring-primary-container/20'}`}
          />
          <div className="flex items-center justify-between gap-2">
            <span className={`font-mono-sm text-mono-sm ${trimmed.length > 0 && trimmed.length < 2 ? 'text-secondary' : 'text-on-surface-variant'}`}>
              2–40 Zeichen · {trimmed.length}/40
            </span>
            {error && <span className="font-label-sm text-label-sm text-secondary">{error}</span>}
          </div>
        </div>
        <div className="flex items-start gap-2.5 p-3 rounded-xl bg-surface-container-low border border-outline-variant/60">
          <span className="material-symbols-outlined text-primary text-[20px] shrink-0 mt-0.5">info</span>
          <p className="font-body-md text-body-md text-on-surface-variant">
            Der Benutzername <span className="font-mono-sm text-mono-sm text-on-surface">@{child.username}</span> bleibt unverändert.
          </p>
        </div>
      </form>
    </Modal>
  );
}
