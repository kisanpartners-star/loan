const nodemailer = require('nodemailer');
const env = require('../config/env');
let transporter = null;
if (env.smtp.host) {
  transporter = nodemailer.createTransport({
    host: env.smtp.host,
    port: env.smtp.port,
    secure: env.smtp.port === 465,
    auth: env.smtp.user ? { user: env.smtp.user, pass: env.smtp.pass } : undefined,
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
  const contact = [brand.phone, brand.email, brand.address].filter(Boolean);
  const text = [
    `Your ${name} password reset code is ${otp}.`,
    'This code expires in 10 minutes. If you did not request this change, you can ignore this email.',
    '',
    provider,
    ...contact,
  ].join('\n');
  const subject = `${name.replace(/[\r\n]+/g, ' ').slice(0, 80)} password reset code`;
  const html = `<!doctype html><html><body style="margin:0;background:#f5f7fb;font-family:Arial,sans-serif;color:#172033">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 12px"><tr><td align="center">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#fff;border:1px solid #e5eaf1;border-radius:14px;overflow:hidden">
        <tr><td style="padding:28px 32px;text-align:center;border-bottom:1px solid #edf0f5">
          ${safeLogoUrl ? `<img src="${safeLogoUrl}" alt="${safeName}" style="max-width:180px;max-height:64px;object-fit:contain">` : `<div style="font-size:22px;font-weight:700">${safeName}</div>`}
          ${brand.tagline ? `<div style="margin-top:8px;color:#64748b;font-size:13px">${escapeHtml(brand.tagline)}</div>` : ''}
        </td></tr>
        <tr><td style="padding:32px">
          <h1 style="margin:0 0 12px;font-size:22px">Reset your password</h1>
          <p style="margin:0;color:#475569;line-height:1.6">Use this one-time verification code to reset your ${safeName} account password:</p>
          <div style="margin:24px 0;padding:18px;background:#f1f5f9;border-radius:10px;text-align:center;color:#102a56;font-size:32px;font-weight:700;letter-spacing:8px">${escapeHtml(otp)}</div>
          <p style="margin:0;color:#475569;line-height:1.6">This code expires in <strong>10 minutes</strong>. If you did not request a password reset, you can safely ignore this email.</p>
        </td></tr>
        <tr><td style="padding:20px 32px;background:#f8fafc;border-top:1px solid #edf0f5;color:#64748b;font-size:12px;line-height:1.7">
          <strong style="color:#334155">${escapeHtml(provider)}</strong>
          ${contact.map((item) => `<div>${escapeHtml(item)}</div>`).join('')}
        </td></tr>
      </table>
    </td></tr></table>
  </body></html>`;
  await sendMail({ to, subject, text, html });
}

module.exports = { sendMail, sendPasswordOtp };
