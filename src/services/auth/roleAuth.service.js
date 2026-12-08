'use strict';

const bcrypt = require('bcryptjs');
const { User, DriverProfile } = require('../../models');
const roleApiError = require('../../utils/auth/roleApiError');
const { toPublicDriver } = require('../Driver/driverProfile.service');
const { toUserSummary } = require('../shared/user.service');
const { normalizePhone } = require('../../utils/auth/phone');
const { normalizeUsername } = require('../../utils/auth/username');
const { createRoleSession } = require('./session.service');
const { phoneNotVerifiedError } = require('./phoneVerification.service');

async function findUserByIdentifier(identifier) {
  const filter = identifier.username
    ? { usernameNormalized: normalizeUsername(identifier.username) }
    : { phone: normalizePhone(identifier.phone) };
  return User.findOne(filter).select('+passwordHash');
}

function isEligibleRoleAccount(user, role) {
  return user && !user.isDeleted && user.status === 'active' && user.role === role;
}

async function hasValidRoleCredentials(user, credentials, role) {
  if (!user || !(await bcrypt.compare(credentials.password, user.passwordHash))) {
    return false;
  }
  return isEligibleRoleAccount(user, role);
}

async function loginRole(role, credentials, meta = {}) {
  const user = await findUserByIdentifier(credentials);
  if (!(await hasValidRoleCredentials(user, credentials, role))) {
    throw roleApiError(401, 'بيانات الدخول غير صحيحة', 'INVALID_CREDENTIALS');
  }
  if (!user.phoneVerified) {
    throw phoneNotVerifiedError(user);
  }

  const profile = role === 'driver' ? await DriverProfile.findOne({ user: user._id }) : null;
  const session = await createRoleSession(user._id, role, meta);
  const sessionTokens = {
    accessToken: session.accessToken,
    refreshToken: session.refreshToken,
    expiresIn: session.expiresIn,
  };
  if (role === 'driver') {
    return { ...toPublicDriver(session.user, profile), ...sessionTokens };
  }
  return { user: toUserSummary(session.user), ...sessionTokens };
}

module.exports = { loginRole, findUserByIdentifier };
