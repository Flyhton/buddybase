/** Stabile Installations-/Geräte-ID (auch für Login-Freigaben genutzt). */
export function getOrCreateDeviceId(): string {
  const key = 'buddybase.deviceId';
  let value = localStorage.getItem(key);
  if (!value) {
    value = crypto.randomUUID();
    localStorage.setItem(key, value);
  }
  return value;
}

export function deviceLabel(): string {
  const ua = navigator.userAgent;
  if (/Windows/i.test(ua)) return 'Windows-PC';
  if (/Mac/i.test(ua)) return 'Mac';
  if (/Linux/i.test(ua)) return 'Linux-PC';
  return 'BuddyBase-Gerät';
}
