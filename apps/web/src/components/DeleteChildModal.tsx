import { useEffect, useState } from 'react';
import type { ChildProfile } from '@kidsplace/shared';
import { api } from '../api';
import { Modal } from './Modal';
import { useToast } from './Toast';

const CONSEQUENCES = [
  'Freundschaften und DM-Räume',
  'Nachrichten und Raum-Mitgliedschaften',
  'Regeln, Zeitbudget und Bonuszeit',
  'Geräte, Sessions und Spielzeitdaten',
];

export function DeleteChildModal({
  open, child, pinRequired, onClose, onDeleted,
}: { open: boolean; child: ChildProfile; pinRequired: boolean; onClose: () => void; onDeleted: () => void }) {
  const [confirmName, setConfirmName] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const { showToast } = useToast();

  useEffect(() => {
    if (open) {
      setConfirmName('');
      setPin('');
      setError('');
      setDeleting(false);
    }
  }, [open]);

  const nameMatches = confirmName.trim() === child.displayName;
  const pinValid = !pinRequired || pin.trim().length >= 4;
  const canDelete = nameMatches && pinValid && !deleting;

  const submit = async () => {
    if (!canDelete) return;
    setDeleting(true);
    setError('');
    try {
      await api(`/parent/children/${child.id}`, {
        method: 'DELETE',
        headers: pinRequired ? { 'x-parent-pin': pin.trim() } : undefined,
      });
      showToast({ kind: 'success', title: 'Kind gelöscht', message: `${child.displayName} wurde endgültig entfernt.` });
      onDeleted();
      onClose();
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      if (message.includes('PARENT_PIN_LOCKED')) {
        setError('Zu viele Versuche. Bitte in 15 Minuten erneut versuchen.');
      } else if (message.includes('PARENT_PIN_REQUIRED') || message.includes('PIN')) {
        setError('PIN falsch. Bitte prüfen Sie die Eltern-PIN.');
      } else {
        setError(message || 'Löschen fehlgeschlagen – Bitte versuchen Sie es erneut.');
      }
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={deleting}
      icon="warning"
      iconTone="volt"
      title="Kind endgültig löschen"
      footer={
        <>
          <button
            type="button"
            disabled={deleting}
            className="px-5 py-2.5 rounded-xl bg-surface-container-lowest border border-outline-variant text-on-surface font-label-lg text-label-lg shadow-[0_3px_0_#bbcac6] hover:bg-surface-container-low active:translate-y-[2px] active:shadow-none transition-all disabled:opacity-50"
            onClick={onClose}
          >
            Abbrechen
          </button>
          <button
            type="button"
            data-danger
            disabled={!canDelete}
            className="px-5 py-2.5 rounded-xl bg-secondary-container text-on-secondary font-label-lg text-label-lg shadow-[0_4px_0_#ae3026] hover:brightness-105 active:translate-y-[3px] active:shadow-none transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            onClick={() => void submit()}
          >
            {deleting ? 'Löscht…' : 'Kind endgültig löschen'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-surface-container-low border border-outline-variant">
          <span className="w-2 h-2 rounded-full bg-primary-container shrink-0" />
          <span className="font-label-lg text-label-lg text-on-surface">{child.displayName} (@{child.username}) · Kinder-Konto</span>
        </div>
        <p className="font-body-md text-body-md text-on-surface">Diese Aktion kann nicht rückgängig gemacht werden.</p>
        <div className="bg-surface-container-low border border-outline-variant rounded-xl p-4">
          <p className="font-label-lg text-label-lg text-on-surface mb-2">Entfernt:</p>
          <ul className="space-y-1.5 font-body-md text-body-md text-on-surface-variant">
            {CONSEQUENCES.map((item) => (
              <li key={item} className="flex items-start gap-2.5">
                <span className="mt-2 w-1.5 h-1.5 rounded-full bg-secondary-container shrink-0" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="space-y-1.5">
          <label className="block font-label-lg text-label-lg text-on-surface" htmlFor="delete-confirm-name">
            Zum Bestätigen „{child.displayName}“ eingeben:
          </label>
          <input
            id="delete-confirm-name"
            autoComplete="off"
            value={confirmName}
            onChange={(event) => setConfirmName(event.target.value)}
            className="w-full h-12 px-3.5 rounded-xl bg-surface-container-lowest border border-outline-variant text-on-surface font-body-lg text-body-lg placeholder:text-outline focus:outline-none focus:border-primary-container focus:ring-2 focus:ring-primary-container/20 transition-colors"
            placeholder={child.displayName}
          />
        </div>
        {pinRequired && (
          <div className="space-y-1.5">
            <label className="block font-label-lg text-label-lg text-on-surface" htmlFor="delete-parent-pin">
              Eltern-PIN (falls gesetzt):
            </label>
            <input
              id="delete-parent-pin"
              type="password"
              inputMode="numeric"
              maxLength={10}
              value={pin}
              onChange={(event) => setPin(event.target.value.replace(/\D/g, ''))}
              className="w-44 h-12 px-3.5 rounded-xl bg-surface-container-lowest border border-outline-variant text-on-surface font-mono-md text-mono-md tracking-[0.3em] placeholder:text-on-surface-variant/60 focus:outline-none focus:border-primary-container focus:ring-2 focus:ring-primary-container/20 transition-colors"
              placeholder="••••"
            />
          </div>
        )}
        {error && (
          <div className="rounded-xl bg-error-container/60 border border-secondary-fixed px-3.5 py-2.5 font-label-sm text-label-sm text-on-error-container" role="alert">
            {error}
          </div>
        )}
      </div>
    </Modal>
  );
}
