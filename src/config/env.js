const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });
['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET'].forEach((k) => {
  if (!process.env[k]) { console.error(`Missing env var ${k}`); process.exit(1); }
});
if (!process.env.MONGODB_URI && !process.env.MONGO_URI) {
  console.error('Missing env var MONGODB_URI (or MONGO_URI)');
  process.exit(1);
}
module.exports = {
  nodeEnv: process.env.NODE_ENV || 'development',
  mongoUri: process.env.MONGODB_URI || process.env.MONGO_URI,
  clientUrls: (process.env.CLIENT_URLS || 'http://localhost:5173').split(',').map((s) => s.trim()),
  accessSecret: process.env.JWT_ACCESS_SECRET,
  refreshSecret: process.env.JWT_REFRESH_SECRET,
  accessTtl: process.env.ACCESS_TTL || '15m',
  refreshTtlDays: Number(process.env.REFRESH_TTL_DAYS) || 7,
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  bossPanelPath: process.env.BOSS_PANEL_PATH || 'boss-secret-panel',
  boss: { name: process.env.BOSS_NAME, email: process.env.BOSS_EMAIL, password: process.env.BOSS_PASSWORD },
  smtp: {
    host: process.env.SMTP_HOST || (process.env.SMTP_USER?.toLowerCase().endsWith('@gmail.com') ? 'smtp.gmail.com' : undefined),
    port: Number(process.env.SMTP_PORT) || 587,
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
  mailFrom: process.env.MAIL_FROM || 'no-reply@bankszone.com',
  mailContact: {
    phone: process.env.MAIL_CONTACT_PHONE || '',
    email: process.env.MAIL_CONTACT_EMAIL || process.env.BOSS_EMAIL || process.env.MAIL_FROM || '',
    address: process.env.MAIL_CONTACT_ADDRESS || '',
  },
  webPush: {
    publicKey: process.env.VAPID_PUBLIC_KEY || '',
    privateKey: process.env.VAPID_PRIVATE_KEY || '',
    subject: process.env.VAPID_SUBJECT || '',
  },
};
