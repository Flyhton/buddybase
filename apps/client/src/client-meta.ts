/** Wird beim Start aus der Tauri-App-Version gesetzt (Cutover-Gate). */
let clientVersion = '';

export function setClientVersion(version: string): void {
  clientVersion = version.trim();
}

export function versionHeaders(): Record<string, string> {
  return clientVersion ? { 'X-Client-Version': clientVersion } : {};
}
