'use strict';

const crypto = require('crypto');
const jwt = require('jsonwebtoken');

function hashToken(rawToken) {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function authRevisionOf(user) {
  const value = user?.authRevision;
  return Number.isSafeInteger(value) ? value : 0;
}

function jwtAccessSecret() {
  const secret = process.env.JWT_ACCESS_SECRET;
  if (!secret || !String(secret).trim()) {
    throw new Error('Missing required environment variable: JWT_ACCESS_SECRET');
  }
  return secret.trim();
}

function signAccessToken(user) {
  return jwt.sign(
    {
      sub: String(user._id),
      role: user.role,
      typ: 'access',
      arv: authRevisionOf(user),
    },
    jwtAccessSecret(),
    { expiresIn: process.env.JWT_ACCESS_EXPIRES || '15m' }
  );
}

function verifyAccessToken(token) {
  const payload = jwt.verify(token, jwtAccessSecret());
  if (payload.typ !== 'access') {
    const err = new Error('Invalid access token');
    err.name = 'JsonWebTokenError';
    throw err;
  }
  return payload;
}

function accessTokenMatchesRevision(payload, user) {
  return Number.isSafeInteger(payload?.arv) && payload.arv === authRevisionOf(user);
}

function createRefreshToken() {
  const raw = crypto.randomBytes(48).toString('hex');
  const expiresAt = new Date(
    Date.now() + parseDurationMs(process.env.JWT_REFRESH_EXPIRES || '7d')
  );
  return { raw, tokenHash: hashToken(raw), expiresAt };
}

function parseDurationMs(value) {
  const match = String(value).trim().match(/^(\d+)([smhd])$/i);
  if (!match) {
    throw new Error(
      `Invalid duration "${value}". Use formats like 15m, 7d (s|m|h|d).`
    );
  }
  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  const multipliers = {
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000,
  };
  return amount * multipliers[unit];
}

module.exports = {
  hashToken,
  authRevisionOf,
  signAccessToken,
  verifyAccessToken,
  accessTokenMatchesRevision,
  createRefreshToken,
};
