const { isIP } = require('node:net');
const rateLimit = require('express-rate-limit');

function normalizeIpPort(ip) {
  if (typeof ip !== 'string') return ip;

  const ipv4WithPort = /^((?:\d{1,3}\.){3}\d{1,3}):(\d{1,5})$/.exec(ip);
  if (ipv4WithPort && isIP(ipv4WithPort[1]) === 4 && Number(ipv4WithPort[2]) > 0 && Number(ipv4WithPort[2]) <= 65535) {
    return ipv4WithPort[1];
  }

  const ipv6WithPort = /^\[([^\]]+)\]:(\d{1,5})$/.exec(ip);
  if (ipv6WithPort && isIP(ipv6WithPort[1]) === 6 && Number(ipv6WithPort[2]) > 0 && Number(ipv6WithPort[2]) <= 65535) {
    return ipv6WithPort[1];
  }

  return ip;
}

function normalizeRequestIp(req, res, next) {
  const normalizedIp = normalizeIpPort(req.ip);
  if (normalizedIp !== req.ip) {
    Object.defineProperty(req, 'ip', { configurable: true, value: normalizedIp });
  }
  next();
}

const make = (windowMs, max, message) => rateLimit({ windowMs, max, standardHeaders: true, legacyHeaders: false, message: { success: false, message } });
exports.normalizeIpPort = normalizeIpPort;
exports.normalizeRequestIp = normalizeRequestIp;
exports.apiLimiter = make(15 * 60 * 1000, 600, 'Too many requests, please slow down.');
exports.loginLimiter = make(15 * 60 * 1000, 20, 'Too many login attempts. Try again in 15 minutes.');
exports.registerLimiter = make(60 * 60 * 1000, 10, 'Too many registrations from this IP. Try again later.');
exports.resetLimiter = make(60 * 60 * 1000, 10, 'Too many password reset requests. Try again later.');
