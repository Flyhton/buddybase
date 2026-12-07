import { useState } from 'react';
import { openUrl } from '@tauri-apps/plugin-opener';
import type { FriendInviteCreated, FriendInvitePreview } from '@kidsplace/shared';
import { api, post } from '../api';
import { AvatarFace } from '../AvatarFace';
import { ClientSheet } from './ClientSheet';
import { useToast } from './Toast';
import { downloadInviteEmail } from './invite-email';

export function InviteSheet({
  open, onClose, onRefresh, inviterName,
}: { open: boolean; onClose: () => void; onRefresh: () => Promise<void>; inviterName: string }) {
  const [created, setCreated] = useState<FriendInviteCreated | null>(null);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');
  const [codeInput, setCodeInput] = useState('');
  const [preview, setPreview] = useState<FriendInvitePreview | null>(null);
  const [previewError, setPreviewError] = useState('');
  const [previewing, setPreviewing] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const { showToast } = useToast();

  const createInvite = async () => {
    setCreating(true);
    setCreateError('');
    try {
      setCreated(await post<FriendInviteCreated>('/invites'));
    } catch (error) {
      setCreateError(error instanceof Error ? error.message : 'Einladung konnte nicht erstellt werden.');
    } finally {
      setCreating(false);
    }
  };

  const shareText = created
    ? `Hey! Ich lade dich zu BuddyBase ein. Öffne den Link am PC: ${created.url}\nCode: ${created.code}`
    : '';

  const share = async (target: 'whatsapp' | 'email' | 'copy' | 'html') => {
    if (!created) return;
    try {
      if (target === 'copy') {
        await navigator.clipboard.writeText(created.url);
        showToast({ kind: 'success', title: 'Link kopiert', message: 'Du kannst ihn jetzt einfügen und verschicken.' });
        return;
      }
      if (target === 'html') {
        downloadInviteEmail({ inviterName, link: created.url, code: created.code });
        showToast({ kind: 'success', title: 'HTML-E-Mail gespeichert', message: 'Öffne die Datei im Browser und füge sie in dein E-Mail-Programm ein.' });
        return;
      }
      const url = target === 'whatsapp'
        ? `https://wa.me/?text=${encodeURIComponent(shareText)}`
        : `mailto:?subject=${encodeURIComponent('Einladung zu BuddyBase')}&body=${encodeURIComponent(shareText)}`;
      await openUrl(url);
    } catch {
      showToast({ kind: 'error', title: 'Teilen fehlgeschlagen', message: 'Bitte kopiere den Link und füge ihn manuell ein.' });
    }
  };

  const previewInvite = async () => {
    const code = codeInput.trim();
    if (!code) return;
    setPreviewing(true);
    setPreviewError('');
    try {
      const result = await api<FriendInvitePreview>(`/invites/${encodeURIComponent(code)}`);
      if (!result.valid) {
        setPreview(result);
        setPreviewError(result.reason === 'expired'
          ? 'Diese Einladung ist abgelaufen.'
          : result.reason === 'used'
            ? 'Diese Einladung wurde bereits verwendet.'
            : 'Dieser Einladungscode wurde nicht gefunden.');
      } else {
        setPreview(result);
      }
    } catch (error) {
      setPreviewError(error instanceof Error ? error.message : 'Einladung konnte nicht geprüft werden.');
    } finally {
      setPreviewing(false);
    }
  };

  const accept = async () => {
    const code = codeInput.trim();
    if (!code || !preview?.valid) return;
    setAccepting(true);
    try {
      await post(`/invites/${encodeURIComponent(code)}/accept`);
      showToast({
        kind: 'success',
        title: 'Einladung angenommen',
        message: `Du und ${preview.inviter?.displayName ?? 'dein Buddy'} seid jetzt verbunden — eure Eltern müssen die Freundschaft noch freigeben.`,
      });
      setPreview(null);
      setCodeInput('');
      await onRefresh();
      onClose();
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      showToast({
        kind: 'error',
        title: 'Annahme fehlgeschlagen',
        message: message.includes('REQUESTS_BLOCKED')
          ? 'Du hast fremde Anfragen blockiert. Ein Elternteil kann das im Dashboard ändern.'
          : message.includes('ALREADY_EXISTS')
            ? 'Ihr seid schon befreundet oder habt bereits eine offene Anfrage.'
            : message || 'Bitte versuche es erneut.',
      });
    } finally {
      setAccepting(false);
    }
  };

  return (
    <ClientSheet
      open={open}
      onClose={onClose}
      title="Freund einladen"
      icon="person_add"
      subtitle="Per WhatsApp, E-Mail oder als Link. Eltern geben die Freundschaft weiterhin frei."
      footer={<button type="button" onClick={onClose}>Schließen</button>}
    >
      <div className="stack">
        <div className="invite-block">
          <h3>Einladungslink erstellen</h3>
          {created ? (
            <>
              <label className="invite-label">Link
                <input readOnly value={created.url} onFocus={(event) => event.currentTarget.select()} />
              </label>
              <label className="invite-label">Code
                <input readOnly value={created.code} onFocus={(event) => event.currentTarget.select()} />
              </label>
              <div className="invite-actions">
                <button type="button" onClick={() => void share('whatsapp')}>WhatsApp</button>
                <button type="button" className="ghost" onClick={() => void share('email')}>E-Mail</button>
                <button type="button" className="ghost" onClick={() => void share('html')}>HTML-Mail</button>
                <button type="button" className="ghost" onClick={() => void share('copy')}>Link kopieren</button>
              </div>
              <button type="button" className="ghost" onClick={() => void createInvite()} disabled={creating}>
                {creating ? 'Erstelle…' : 'Neuen Link erstellen'}
              </button>
            </>
          ) : (
            <>
              <p className="muted">Erstelle einen Link, den du per WhatsApp oder E-Mail verschicken kannst. Er ist 7 Tage gültig.</p>
              <button type="button" onClick={() => void createInvite()} disabled={creating}>
                {creating ? 'Erstelle…' : 'Einladungslink erstellen'}
              </button>
              {createError && <div className="alert">{createError}</div>}
            </>
          )}
        </div>

        <div className="invite-block">
          <h3>Einladung annehmen</h3>
          <p className="muted">Füge den Code oder den Link ein, den du bekommen hast.</p>
          <div className="invite-accept-row">
            <input
              value={codeInput}
              onChange={(event) => { setCodeInput(event.target.value); setPreview(null); setPreviewError(''); }}
              placeholder="Code oder Einladungslink"
              aria-label="Einladungscode oder Link"
            />
            <button type="button" onClick={() => void previewInvite()} disabled={previewing || !codeInput.trim()}>
              {previewing ? 'Prüfe…' : 'Prüfen'}
            </button>
          </div>
          {previewError && <div className="alert">{previewError}</div>}
          {preview?.valid && (
            <div className="invite-preview">
              <span className="friend-avatar"><AvatarFace value={preview.inviter?.avatar ?? ''} /></span>
              <div>
                <strong>{preview.inviter?.displayName}</strong>
                <span className="muted">@{preview.inviter?.username}</span>
              </div>
              <div className="invite-actions">
                <button type="button" onClick={() => void accept()} disabled={accepting}>
                  {accepting ? 'Nehme an…' : 'Annehmen'}
                </button>
                <button type="button" className="ghost" onClick={() => { setPreview(null); setCodeInput(''); }}>Ablehnen</button>
              </div>
            </div>
          )}
          <p className="muted small">Die Freundschaft wird erst aktiv, wenn beide Elternhäuser zugestimmt haben.</p>
        </div>
      </div>
    </ClientSheet>
  );
}
