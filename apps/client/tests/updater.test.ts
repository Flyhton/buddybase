import { describe, expect, it } from 'vitest';
import { checkOnStartup, installUpdate, type UpdateState } from '../src/updater';

describe('Auto-Update', () => {
  it('meldet außerhalb von Tauri korrekt, dass Updates nur desktopseitig laufen', async () => {
    const states: UpdateState[] = [];
    await checkOnStartup((state) => states.push(state));
    expect(states.at(-1)?.status).toBe('unavailable');
  });

  it('verhindert Installation im Browser', async () => {
    const states: UpdateState[] = [];
    await installUpdate((state) => states.push(state));
    expect(states.at(-1)?.status).toBe('unavailable');
  });
});
