export function isImageAvatar(value?: string | null): boolean {
  return Boolean(value && value.startsWith('/assets/avatars/'));
}

/**
 * Zeigt einen Avatar an: entweder ein Emoji oder ein illustriertes Stitch-Bild.
 * In runden Containern (`avatar-img`) oder inline (`inline`).
 */
export function AvatarFace({ value, inline }: { value?: string | null; inline?: boolean }) {
  const avatar = value || '🦊';
  if (isImageAvatar(avatar)) {
    return <img src={avatar} alt="" draggable={false} className={inline ? 'avatar-inline' : 'avatar-img'} />;
  }
  return <>{avatar}</>;
}
