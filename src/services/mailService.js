const nodemailer = require('nodemailer');
const env = require('../config/env');
let transporter = null;
if (env.smtp.host) {
  transporter = nodemailer.createTransport({
    host: env.smtp.host,
    port: env.smtp.port,
    secure: env.smtp.port === 465,
    auth: env.smtp.user ? {
      user: env.smtp.user,
      pass: env.smtp.user.toLowerCase().endsWith('@gmail.com') ? env.smtp.pass?.replace(/\s/g, '') : env.smtp.pass,
    } : undefined,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 30000,
  });
}
// Sends through SMTP when configured; otherwise logs the message (development).
async function sendMail({ to, subject, text, html }) {
  if (env.nodeEnv === 'production' && !transporter) throw new Error('SMTP must be configured to send email in production');
  if (!transporter) { console.log(`[mail:dev] to=${to} subject="${subject}"\n${text}`); return; }
  await transporter.sendMail({ from: env.mailFrom, to, subject, text, html });
}

const escapeHtml = (value) => String(value || '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));

async function sendPasswordOtp({ to, otp, brand }) {
  const name = brand.name || 'Banks Zone';
  const provider = brand.provider || 'Today Technologies Pvt Ltd';
  const safeName = escapeHtml(name);
  const logoUrl = brand.logoUrl ? new URL(brand.logoUrl, brand.baseUrl) : null;
  const safeLogoUrl = logoUrl && ['http:', 'https:'].includes(logoUrl.protocol) ? escapeHtml(logoUrl.href) : '';
  const contact = [
    brand.address && { label: 'Office address', value: brand.address },
    brand.location && { label: 'Location', value: brand.location },
    brand.phone && { label: 'Phone', value: brand.phone },
    brand.email && { label: 'Email', value: brand.email },
  ].filter(Boolean);
  const text = [
    `Your ${name} password reset code is ${otp}.`,
    'This code expires in 10 minutes. If you did not request this change, you can ignore this email.',
    '',
    provider,
    ...contact.map(({ label, value }) => `${label}: ${value}`),
  ].join('\n');
  const subject = `${name.replace(/[\r\n]+/g, ' ').slice(0, 80)} password reset code`;
  const contactHtml = contact.map(({ label, value }) => `
    <tr>
      <td valign="top" style="padding:5px 12px 5px 0;color:#94a3b8;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;white-space:nowrap">${escapeHtml(label)}</td>
      <td style="padding:5px 0;color:#475569;font-size:12px;line-height:1.6;word-break:break-word">${escapeHtml(value)}</td>
    </tr>`).join('');
  const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"></head>
  <body style="margin:0;padding:0;background:#f3f6fc;font-family:Arial,Helvetica,sans-serif;color:#172033">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0">Your ${safeName} password reset code is ready. It expires in 10 minutes.</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#f3f6fc">
      <tr><td align="center" style="padding:32px 14px">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;background:#fff;border:1px solid #e3e9f3;border-radius:16px;overflow:hidden;box-shadow:0 12px 34px rgba(18,42,91,.10)">
          <tr><td height="5" style="height:5px;background:#f97316;font-size:0;line-height:0">&nbsp;</td></tr>
          <tr><td style="padding:24px 28px;background:#fff">
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>
              <td width="64" valign="middle" style="padding-right:14px">
                ${safeLogoUrl ? `<img src="${safeLogoUrl}" alt="${safeName}" width="58" style="display:block;width:58px;max-width:58px;max-height:58px;object-fit:contain;border:0">` : `<div style="width:50px;height:50px;border-radius:14px;background:#0b2a7a;color:#fff;text-align:center;line-height:50px;font-size:22px;font-weight:700">W</div>`}
              </td>
              <td valign="middle">
                <div style="color:#0b2a7a;font-size:19px;font-weight:800;line-height:1.25">${safeName}</div>
                ${brand.tagline ? `<div style="margin-top:4px;color:#64748b;font-size:12px;line-height:1.5">${escapeHtml(brand.tagline)}</div>` : `<div style="margin-top:4px;color:#f97316;font-size:11px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase">Loans, simplified</div>`}
              </td>
              <td align="right" valign="middle" style="color:#94a3b8;font-size:11px;font-weight:700;letter-spacing:.7px;text-transform:uppercase">Secure<br>verification</td>
            </tr></table>
          </td></tr>
          <tr><td style="padding:30px 28px 28px;background:#0b2a7a;background-image:linear-gradient(135deg,#0b2a7a 0%,#123f99 100%)">
            <div style="display:inline-block;padding:6px 10px;border:1px solid rgba(255,255,255,.24);border-radius:20px;background:rgba(255,255,255,.10);color:#fff;font-size:11px;font-weight:700;letter-spacing:.7px;text-transform:uppercase">Password reset</div>
            <h1 style="margin:16px 0 9px;color:#fff;font-size:25px;line-height:1.25">Your verification code</h1>
            <p style="margin:0;color:#dbeafe;font-size:14px;line-height:1.7">Use this one-time code to securely reset your ${safeName} account password.</p>
          </td></tr>
          <tr><td style="padding:28px">
            <div style="padding:22px 16px;border:1px solid #e4eaf4;border-radius:12px;background:#f7f9fd;text-align:center">
              <div style="margin-bottom:10px;color:#64748b;font-size:11px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase">Your one-time password</div>
              <div style="display:inline-block;padding:12px 18px;border-radius:9px;background:#fff;color:#0b2a7a;font-size:32px;font-weight:800;letter-spacing:9px;line-height:1.2">${escapeHtml(otp)}</div>
              <div style="margin-top:12px;color:#64748b;font-size:12px">Enter this code on the password reset page.</div>
            </div>
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-top:20px">
              <tr><td width="4" style="width:4px;border-radius:4px;background:#f97316;font-size:0">&nbsp;</td>
                <td style="padding:2px 0 2px 12px;color:#475569;font-size:13px;line-height:1.7">This code expires in <strong style="color:#0b2a7a">10 minutes</strong>. If you did not request a password reset, you can safely ignore this email.</td>
              </tr>
            </table>
          </td></tr>
          <tr><td style="padding:22px 28px;background:#f8fafc;border-top:1px solid #e8edf5">
            <div style="margin-bottom:12px;color:#0b2a7a;font-size:12px;font-weight:800">${escapeHtml(provider)}</div>
            ${contact.length ? `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:500px">${contactHtml}</table>` : ''}
            <div style="margin-top:16px;padding-top:13px;border-top:1px solid #e8edf5;color:#94a3b8;font-size:10px;line-height:1.6">This is an automated security email. Please do not share your verification code with anyone.</div>
          </td></tr>
        </table>
        <div style="padding:16px 8px 0;color:#94a3b8;font-size:11px;line-height:1.6;text-align:center">${safeName} · Secure account recovery</div>
      </td></tr>
    </table>
  </body></html>`;
  await sendMail({ to, subject, text, html });
}

module.exports = { sendMail, sendPasswordOtp };
