import { isTauri } from '@tauri-apps/api/core';
import { check, type Update } from '@tauri-apps/plugin-updater';
import { relaunch } from '@tauri-apps/plugin-process';

export type UpdateState =
  | { status: 'idle' | 'checking' | 'uptodate' | 'unavailable' | 'error'; detail?: string }
  | { status: 'available'; version: string; progress: number }
  | { status: 'installing'; progress: number };

export type ProgressListener = (state: UpdateState) => void;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Nicht-blockierender Check beim App-Start. */
export async function checkOnStartup(listener: ProgressListener): Promise<void> {
  if (!isTauri()) {
    listener({ status: 'unavailable', detail: 'Update-Check ist nur in der Desktop-App verfügbar.' });
    return;
  }
  try {
    listener({ status: 'checking' });
    const update = await check();
    if (!update) {
      listener({ status: 'uptodate', detail: 'App ist aktuell.' });
      return;
    }
    listener({ status: 'available', version: update.version, progress: 0 });
  } catch (error) {
    listener({ status: 'error', detail: errorMessage(error) });
  }
}

/** Manueller Check inklusive Download, Installation und Neustart. */
export async function installUpdate(listener: ProgressListener): Promise<void> {
  if (!isTauri()) {
    listener({ status: 'unavailable', detail: 'Updates werden nur in der Desktop-App installiert.' });
    return;
  }
  try {
    const update: Update | null = await check();
    if (!update) {
      listener({ status: 'uptodate', detail: 'App ist aktuell.' });
      return;
    }
    listener({ status: 'available', version: update.version, progress: 0 });
    let downloaded = 0;
    let total = 0;
    await update.downloadAndInstall((event) => {
      if (event.event === 'Started') total = event.data.contentLength ?? 0;
      if (event.event === 'Progress') {
        downloaded += event.data.chunkLength;
        const progress = total > 0 ? Math.min(100, Math.round((downloaded / total) * 100)) : 0;
        listener({ status: 'installing', progress });
      }
    });
    listener({ status: 'installing', progress: 100 });
    await relaunch();
  } catch (error) {
    listener({ status: 'error', detail: errorMessage(error) });
  }
}
