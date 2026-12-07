export interface InviteEmailData {
  inviterName: string;
  link: string;
  code: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function inviteEmailSubject(data: InviteEmailData): string {
  return `${data.inviterName} lädt dich zu BuddyBase ein`;
}

export function inviteEmailText(data: InviteEmailData): string {
  return [
    `${data.inviterName} lädt dich zu BuddyBase ein.`,
    '',
    'BuddyBase ist ein privater Chat- und Voice-Raum für Kinder und ihre Freunde.',
    'Keine Werbung, keine öffentlichen Fremden, keine Feeds.',
    '',
    `Einladung öffnen: ${data.link}`,
    `Oder Code im Client eingeben: ${data.code}`,
    '',
    'So geht es:',
    '1. BuddyBase auf dem Windows-PC öffnen.',
    '2. Zu „Freunde“ wechseln und „Einladen“ öffnen.',
    '3. Code einfügen, prüfen und annehmen.',
    '',
    'Deine Eltern müssen die Freundschaft noch freigeben. Erst dann wird der Chat aktiv.',
    '',
    'buddy-base.de',
  ].join('\n');
}

export function inviteEmailHtml(data: InviteEmailData): string {
  const inviter = escapeHtml(data.inviterName);
  const link = escapeHtml(data.link);
  const code = escapeHtml(data.code);
  return `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(inviteEmailSubject(data))}</title>
</head>
<body style="margin:0;padding:0;background:#f4f7fa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1e293b;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${inviter} lädt dich zu BuddyBase ein.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f7fa;padding:24px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;">
<tr><td style="background:#00b4a2;padding:24px 28px;">
  <div style="font-size:22px;font-weight:700;color:#ffffff;">BuddyBase</div>
  <div style="font-size:13px;color:#d1faf5;margin-top:2px;">Deine sichere Base für echte Freunde</div>
</td></tr>
<tr><td style="padding:28px;">
  <p style="margin:0 0 8px;font-size:14px;color:#64748b;">Freundschafts-Einladung</p>
  <h1 style="margin:0 0 16px;font-size:26px;line-height:1.2;color:#1e293b;">${inviter} lädt dich zu BuddyBase ein</h1>
  <p style="margin:0 0 20px;font-size:16px;line-height:1.6;color:#475569;">BuddyBase ist ein privater Chat- und Voice-Raum für Kinder und ihre Freunde. Keine Werbung, keine öffentlichen Fremden, keine Feeds.</p>
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 22px;"><tr><td style="border-radius:12px;background:#00b4a2;"><a href="${link}" target="_blank" rel="noopener" style="display:inline-block;padding:14px 24px;font-size:16px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:12px;">Einladung öffnen</a></td></tr></table>
  <p style="margin:0 0 8px;font-size:14px;color:#64748b;">Oder Code im BuddyBase-Client eingeben:</p>
  <div style="margin:0 0 22px;padding:14px 18px;background:#f4f7fa;border:1px solid #e2e8f0;border-radius:12px;font-family:'Courier New',monospace;font-size:22px;font-weight:700;letter-spacing:2px;color:#006b5f;">${code}</div>
  <ol style="margin:0 0 20px;padding-left:20px;font-size:15px;line-height:1.7;color:#475569;">
    <li>BuddyBase auf dem Windows-PC öffnen.</li>
    <li>Zu <strong>Freunde</strong> wechseln und <strong>Einladen</strong> öffnen.</li>
    <li>Code einfügen, prüfen und annehmen.</li>
  </ol>
  <div style="padding:14px 16px;background:#fff8e1;border:1px solid #ffe082;border-radius:12px;font-size:13px;line-height:1.6;color:#5b4300;">Deine Eltern müssen die Freundschaft noch freigeben. Erst dann wird der Chat aktiv.</div>
</td></tr>
<tr><td style="padding:18px 28px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:12px;line-height:1.6;color:#64748b;">
  Du hast diese Einladung von ${inviter} erhalten. Wenn du sie nicht erwartest, kannst du sie ignorieren.<br>
  <a href="https://buddy-base.de" style="color:#006b5f;text-decoration:none;">buddy-base.de</a> · Keine Werbung · Keine öffentlichen Fremden
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

export function downloadInviteEmail(data: InviteEmailData): void {
  const html = inviteEmailHtml(data);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'buddybase-einladung.html';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
