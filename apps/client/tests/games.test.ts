import { describe, expect, it } from 'vitest';
import { matchGame } from '@kidsplace/shared';

describe('Spiel-Erkennung', () => {
  it('erkennt bekannte Spiele anhand der EXE', () => {
    expect(matchGame({ exe: 'RobloxPlayerBeta.exe', title: 'Roblox' })?.id).toBe('roblox');
    expect(matchGame({ exe: 'cs2.exe', title: 'Counter-Strike 2' })?.id).toBe('cs2');
  });

  it('unterscheidet Java-Programme über den Fenstertitel', () => {
    expect(matchGame({ exe: 'javaw.exe', title: 'Minecraft 1.21' })?.id).toBe('minecraft-java');
    expect(matchGame({ exe: 'javaw.exe', title: 'Eclipse IDE' })).toBeNull();
  });

  it('unterscheidet Source-Spiele mit derselben EXE', () => {
    expect(matchGame({ exe: 'hl2.exe', title: 'Team Fortress 2' })?.id).toBe('team-fortress-2');
    expect(matchGame({ exe: 'hl2.exe', title: 'Half-Life 2' })?.id).toBe('half-life-2');
    expect(matchGame({ exe: 'hl2.exe', title: 'Unbekannt' })).toBeNull();
  });

  it('ignoriert unbekannte Programme', () => {
    expect(matchGame({ exe: 'explorer.exe', title: 'Downloads' })).toBeNull();
    expect(matchGame({ exe: 'chrome.exe', title: 'YouTube' })).toBeNull();
  });
});
