const webPush = require('web-push');
const env = require('../config/env');

const configured = Boolean(env.webPush.publicKey && env.webPush.privateKey && env.webPush.subject);
if (configured) {
  webPush.setVapidDetails(env.webPush.subject, env.webPush.publicKey, env.webPush.privateKey);
}

exports.isConfigured = configured;
exports.publicKey = env.webPush.publicKey;
exports.send = (subscription, payload) => {
  if (!configured) throw new Error('Web Push is not configured on this server');
  return webPush.sendNotification(subscription, payload);
};
