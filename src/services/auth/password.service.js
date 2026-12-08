'use strict';

const bcrypt = require('bcryptjs');
const { User, RefreshToken } = require('../../models');
const roleApiError = require('../../utils/auth/roleApiError');
const { runInTransaction } = require('../../utils/shared/runInTransaction');
const {
  ensureNotificationCollection,
  recordPasswordChangedNotification,
} = require('../shared/notification.service');
const { createRoleSession, withRoleFilter } = require('./session.service');
const { normalizePhone } = require('../../utils/auth/phone');
const { isValidOtp } = require('../shared/otp.service');

function activeAccount(userId, role) {
  return { _id: userId, role, status: 'active', isDeleted: { $ne: true } };
}

function invalidResetCode() {
  return roleApiError(400, 'رمز إعادة التعيين غير صالح أو منتهي الصلاحية', 'INVALID_RESET_CODE');
}

/** Sets the password and signs out every session in one transaction. */
async function replacePassword({ userId, role, passwordHash, via }) {
  const at = new Date();
  await ensureNotificationCollection();
  return runInTransaction(async (session) => {
    const updated = await User.updateOne(
      activeAccount(userId, role),
      { $set: { passwordHash }, $inc: { authRevision: 1 } },
      { session }
    );
    if (updated.matchedCount !== 1) return false;
    await RefreshToken.updateMany(
      withRoleFilter({ user: userId, revokedAt: null }, role),
      { $set: { revokedAt: at } },
      { session }
    );
    await recordPasswordChangedNotification(session, { userId, via, at });
    return true;
  });
}

async function changePassword(role, userId, { currentPassword, newPassword }, meta = {}) {
  const user = await User.findOne(activeAccount(userId, role)).select('+passwordHash');
  if (!user) {
    throw roleApiError(401, 'الحساب الحالي غير متاح.', 'INVALID_CREDENTIALS');
  }
  if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
    throw roleApiError(400, 'كلمة المرور الحالية غير صحيحة', 'INVALID_CURRENT_PASSWORD');
  }
  if (currentPassword === newPassword) {
    throw roleApiError(400, 'يجب أن تختلف كلمة المرور الجديدة عن الحالية', 'PASSWORD_UNCHANGED');
  }
  const passwordHash = await bcrypt.hash(newPassword, 10);
  if (!(await replacePassword({ userId, role, passwordHash, via: 'change' }))) {
    throw roleApiError(401, 'الحساب الحالي غير متاح.', 'INVALID_CREDENTIALS');
  }
  const session = await createRoleSession(userId, role, meta);
  return {
    accessToken: session.accessToken,
    refreshToken: session.refreshToken,
    expiresIn: session.expiresIn,
  };
}

async function findActiveRoleUserByPhone(role, phone) {
  return User.findOne({
    phone: normalizePhone(phone),
    role,
    status: 'active',
    isDeleted: { $ne: true },
  });
}

async function resetPasswordWithOtp(role, { phone, code, newPassword }) {
  const user = await findActiveRoleUserByPhone(role, phone);
  if (!user || !isValidOtp(code)) {
    throw invalidResetCode();
  }
  const passwordHash = await bcrypt.hash(newPassword, 10);
  if (!(await replacePassword({ userId: user._id, role, passwordHash, via: 'reset' }))) {
    throw invalidResetCode();
  }
  return { reset: true };
}

module.exports = {
  changePassword,
  resetPasswordWithOtp,
};
