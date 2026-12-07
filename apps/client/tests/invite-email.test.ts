import { describe, expect, it } from 'vitest';
import { inviteEmailHtml, inviteEmailText } from '../src/components/invite-email';

const data = {
  inviterName: 'Elyas',
  link: 'https://buddy-base.de/invite?code=78CJNCZ6TKTS',
  code: '78CJ-NCZ6-TKTS',
};

describe('Einladungs-E-Mail', () => {
  it('enthält den korrekten Einladungslink und Code', () => {
    const html = inviteEmailHtml(data);
    expect(html).toContain(data.link);
    expect(html).toContain(data.code);
    expect(html).toContain('Elyas');
    expect(html).not.toContain('VITE_CLIENT_URL');
    expect(html).not.toContain('buddy-base.deVITE');
  });

  it('liefert eine Plaintext-Alternative', () => {
    const text = inviteEmailText(data);
    expect(text).toContain(data.link);
    expect(text).toContain(data.code);
    expect(text).toContain('Eltern');
  });

  it('escaped den Einladernamen', () => {
    const html = inviteEmailHtml({ ...data, inviterName: '<Elyas & Co>' });
    expect(html).toContain('&lt;Elyas &amp; Co&gt;');
    expect(html).not.toContain('<Elyas & Co>');
  });
});
