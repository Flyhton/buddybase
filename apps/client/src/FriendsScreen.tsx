import { useMemo, useState } from 'react';
import type { FriendshipView, RoomView } from '@kidsplace/shared';
import { AvatarFace } from './AvatarFace';
import { InviteSheet } from './components/InviteSheet';

interface VoiceOccupant {
  identity: string;
  name: string;
}

interface FriendsScreenProps {
  accountId: string;
  inviterName: string;
  friendships: FriendshipView[];
  rooms: RoomView[];
  voiceOccupancy: Record<string, VoiceOccupant[]>;
  onOpenRoom: (roomId: string) => void;
  onJoinVoice: (roomId: string) => void;
  onStartCall: (roomId: string) => void;
  onApprove: (friendshipId: string) => Promise<void>;
  onRequest: (username: string) => Promise<void>;
  onRefresh: () => Promise<void>;
}

function voiceRoomFor(
  peer: FriendshipView['peer'],
  voiceOccupancy: Record<string, VoiceOccupant[]>,
): string | null {
  for (const [roomId, occupants] of Object.entries(voiceOccupancy)) {
    if (occupants.some((person) => person.identity === peer.id || person.name === peer.displayName)) {
      return roomId;
    }
  }
  return null;
}

export function FriendsScreen({
  accountId,
  inviterName,
  friendships,
  rooms,
  voiceOccupancy,
  onOpenRoom,
  onJoinVoice,
  onStartCall,
  onApprove,
  onRequest,
  onRefresh,
}: FriendsScreenProps) {
  const [query, setQuery] = useState('');
  const [invite, setInvite] = useState('');
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteMessage, setInviteMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);

  const approved = useMemo(
    () => friendships.filter((friendship) => friendship.status === 'approved'),
    [friendships],
  );
  const pendingForMe = useMemo(
    () => friendships.filter(
      (friendship) => friendship.status === 'pending_child' && friendship.requesterId !== accountId,
    ),
    [accountId, friendships],
  );
  const waiting = useMemo(
    () => friendships.filter(
      (friendship) => friendship.status === 'pending_parents'
        || (friendship.status === 'pending_child' && friendship.requesterId === accountId),
    ),
    [accountId, friendships],
  );

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return approved;
    return approved.filter((friendship) => (
      friendship.peer.displayName.toLowerCase().includes(term)
      || friendship.peer.username.toLowerCase().includes(term)
    ));
  }, [approved, query]);

  const online = visible.filter((friendship) => friendship.peerOnline);
  const offline = visible.filter((friendship) => !friendship.peerOnline);
  const totalOnline = approved.filter((friendship) => friendship.peerOnline).length;

  const roomName = (roomId: string) => rooms.find((room) => room.id === roomId)?.name ?? 'Sprachraum';

  const submitInvite = async () => {
    const username = invite.trim();
    if (!username || inviteBusy) return;
    setInviteBusy(true);
    setInviteMessage(null);
    try {
      await onRequest(username);
      setInvite('');
      setInviteMessage({
        kind: 'ok',
        text: 'Anfrage gesendet. Jetzt müssen noch du und die Eltern der Gegenseite bestätigen.',
      });
    } catch (error) {
      setInviteMessage({
        kind: 'error',
        text: error instanceof Error ? error.message : 'Anfrage konnte nicht gesendet werden.',
      });
    } finally {
      setInviteBusy(false);
    }
  };

  const renderFriend = (friendship: FriendshipView) => {
    const activeVoiceRoom = voiceRoomFor(friendship.peer, voiceOccupancy);
    const paused = Boolean(friendship.pausedAt);
    const voiceAllowed = friendship.voiceAllowed !== false;
    const callsAllowed = friendship.callsAllowed !== false;
    return (
      <article className="friend-card" key={friendship.id}>
        <div className="friend-card-main">
          <span className="friend-avatar">
            <AvatarFace value={friendship.peer.avatar} />
            <i className={`status-dot ${friendship.peerOnline ? 'online' : ''}`} />
          </span>
          <div className="friend-meta">
            <div className="friend-name-row">
              <strong>{friendship.peer.displayName}</strong>
              {friendship.family && <span className="friend-tag">Familie</span>}
              {paused && <span className="friend-tag">Pausiert</span>}
              {!paused && !voiceAllowed && <span className="friend-tag">Voice aus</span>}
              {activeVoiceRoom && voiceAllowed && <span className="friend-tag teal">Im Voice</span>}
            </div>
            <span className="friend-sub">
              @{friendship.peer.username} · {paused
                ? 'Von den Eltern pausiert'
                : activeVoiceRoom && voiceAllowed
                  ? `Im Sprachraum: ${roomName(activeVoiceRoom)}`
                  : friendship.peerOnline
                    ? 'Online'
                    : 'Offline'}
            </span>
          </div>
        </div>
        <div className="friend-actions">
          {!paused && voiceAllowed && activeVoiceRoom && (
            <button type="button" onClick={() => onJoinVoice(activeVoiceRoom)}>
              <span className="msr">login</span> Beitreten
            </button>
          )}
          {!paused && friendship.roomId && (
            <button type="button" className="ghost" onClick={() => onOpenRoom(friendship.roomId!)}>
              <span className="msr">forum</span> Chat
            </button>
          )}
          {!paused && voiceAllowed && callsAllowed && friendship.roomId && (
            <button type="button" className="ghost" onClick={() => onStartCall(friendship.roomId!)}>
              <span className="msr">call</span> Anrufen
            </button>
          )}
          {!paused && !voiceAllowed && <span className="muted">Voice von Eltern deaktiviert</span>}
          {!paused && voiceAllowed && !callsAllowed && <span className="muted">Anrufe von Eltern deaktiviert</span>}
          {!friendship.roomId && !activeVoiceRoom && <span className="muted">Chat nach Eltern-Freigabe</span>}
        </div>
      </article>
    );
  };

  return (
    <div className="friends-view">
      <header className="friends-head">
        <div className="friends-head-copy">
          <div className="friends-title-row">
            <h1>Meine Buddies</h1>
            <span className="friend-count">{totalOnline} Online · {approved.length} Gesamt</span>
          </div>
          <p className="muted"><span className="msr">lock</span> Nur von Eltern freigegebene Freunde</p>
        </div>
        <div className="friends-invite-wrap">
          <form
            className="friends-invite"
            onSubmit={(event) => {
              event.preventDefault();
              void submitInvite();
            }}
          >
            <input
              value={invite}
              onChange={(event) => setInvite(event.target.value)}
              placeholder="@Benutzername"
              aria-label="Buddy-Benutzername"
            />
            <button type="submit" disabled={inviteBusy || invite.trim().length < 2}>
              <span className="msr">person_add</span> {inviteBusy ? 'Sendet …' : 'Freund hinzufügen'}
            </button>
            <button type="button" className="ghost" onClick={() => setInviteOpen(true)}>
              <span className="msr">link</span> Einladen
            </button>
          </form>
          <p className="friends-invite-hint">
            Namen sind nicht eindeutig – frag nach dem <strong>@Benutzernamen</strong> oder nutze <strong>Einladen</strong>.
          </p>
        </div>
      </header>

      <div className="friends-toolbar">
        <label className="friends-search">
          <span className="msr">search</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="In meinen Buddies suchen …"
            aria-label="In meinen Buddies suchen"
          />
        </label>
        <span className="muted">{visible.length} Treffer</span>
      </div>

      {inviteMessage && (
        <div className={inviteMessage.kind === 'ok' ? 'friends-note ok' : 'friends-note error'}>
          {inviteMessage.text}
        </div>
      )}

      {pendingForMe.length > 0 && (
        <section className="friends-section">
          <h2><span className="friend-dot online" /> Anfragen an dich ({pendingForMe.length})</h2>
          <div className="friends-list">
            {pendingForMe.map((friendship) => (
              <article className="friend-card pending" key={friendship.id}>
                <div className="friend-card-main">
                  <span className="friend-avatar">
                    <AvatarFace value={friendship.peer.avatar} />
                  </span>
                  <div className="friend-meta">
                    <div className="friend-name-row"><strong>{friendship.peer.displayName}</strong></div>
                    <span className="friend-sub">@{friendship.peer.username} · Möchte mit dir befreundet sein</span>
                  </div>
                </div>
                <div className="friend-actions">
                  <button type="button" onClick={() => void onApprove(friendship.id)}>
                    <span className="msr">check</span> Annehmen
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {waiting.length > 0 && (
        <section className="friends-section">
          <h2><span className="friend-dot waiting" /> Warten auf Freigabe ({waiting.length})</h2>
          <div className="friends-list">
            {waiting.map((friendship) => (
              <article className="friend-card pending" key={friendship.id}>
                <div className="friend-card-main">
                  <span className="friend-avatar">
                    <AvatarFace value={friendship.peer.avatar} />
                  </span>
                  <div className="friend-meta">
                    <div className="friend-name-row"><strong>{friendship.peer.displayName}</strong></div>
                    <span className="friend-sub">
                      @{friendship.peer.username} · {friendship.status === 'pending_child'
                        ? 'Wartet auf die Bestätigung der Gegenseite'
                        : 'Wartet auf die Eltern der Gegenseite'}
                    </span>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      <section className="friends-section">
        <h2><span className="friend-dot online" /> Online ({online.length})</h2>
        {online.length === 0
          ? <p className="friends-empty">Gerade ist niemand online.</p>
          : <div className="friends-list">{online.map(renderFriend)}</div>}
      </section>

      <section className="friends-section">
        <h2><span className="friend-dot" /> Offline ({offline.length})</h2>
        {offline.length === 0
          ? <p className="friends-empty">Keine Offline-Buddies.</p>
          : <div className="friends-list">{offline.map(renderFriend)}</div>}
      </section>

      {approved.length === 0 && pendingForMe.length === 0 && waiting.length === 0 && (
        <div className="friends-empty big">
          <span className="msr">group</span>
          <strong>Noch keine Buddies</strong>
          <p>Füge oben einen <strong>@Benutzernamen</strong> hinzu oder verschicke eine Einladung. Danach müssen du und die Eltern der Gegenseite bestätigen.</p>
        </div>
      )}

      <InviteSheet open={inviteOpen} onClose={() => setInviteOpen(false)} onRefresh={onRefresh} inviterName={inviterName} />
    </div>
  );
}
