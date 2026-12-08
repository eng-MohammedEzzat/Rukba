'use strict';

const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { User, RefreshToken } = require('../../models');
const ApiError = require('../../utils/shared/ApiError');
const { toPublicUser, cleanupImageBestEffort } = require('../shared/user.service');
const { uploadUserImage } = require('../../utils/shared/cloudinary');
const { normalizePhone } = require('../../utils/auth/phone');
const { normalizeUsername } = require('../../utils/auth/username');
const {
  signAccessToken,
  createRefreshToken,
  hashToken,
} = require('../../utils/auth/tokens');
const { runInTransaction } = require('../../utils/shared/runInTransaction');
const { withRoleFilter } = require('./session.service');
const {
  initialPhoneVerified,
  startPhoneVerification,
  phoneNotVerifiedError,
} = require('./phoneVerification.service');

async function userForAccessToken(user) {
  const withRevision = await User.findById(user._id).select('+authRevision');
  if (!withRevision) {
    return user;
  }
  return withRevision;
}

const issueTokenPair = async (user, meta) => {
  const accessToken = signAccessToken(await userForAccessToken(user));
  const refresh = createRefreshToken();

  await RefreshToken.create({
    user: user._id,
    tokenHash: refresh.tokenHash,
    expiresAt: refresh.expiresAt,
    sessionRole: 'passenger',
    userAgent: meta.userAgent || null,
    ip: meta.ip || null,
  });

  return {
    accessToken,
    refreshToken: refresh.raw,
    expiresIn: process.env.JWT_ACCESS_EXPIRES || '15m',
  };
};

const registerPassenger = async (input, meta, imageFile) => {
  const { phone, username, password, fullName } = input;
  const normalizedPhone = normalizePhone(phone);
  const usernameNormalized = normalizeUsername(username);

  const existing = await User.findOne({
    $or: [{ phone: normalizedPhone }, { usernameNormalized }],
  }).select('_id phone username usernameNormalized');

  if (existing) {
    if (existing.phone === normalizedPhone) {
      throw new ApiError(409, 'رقم الهاتف مسجّل مسبقًا');
    }
    throw new ApiError(409, 'اسم المستخدم مستخدم مسبقًا');
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const userId = new mongoose.Types.ObjectId();

  let image;
  if (imageFile) {
    const uploaded = await uploadUserImage(imageFile.buffer, { userId: String(userId) });
    image = { url: uploaded.url, publicId: uploaded.publicId };
  }

  let user;
  try {
    user = await User.create({
      _id: userId,
      phone: normalizedPhone,
      phoneVerified: initialPhoneVerified(),
      username,
      usernameNormalized,
      passwordHash,
      fullName: fullName || '',
      ...(image && { image }),
      role: 'passenger',
      status: 'active',
    });
  } catch (err) {
    if (image) {
      await cleanupImageBestEffort(image.publicId);
    }
    throw err;
  }

  const phoneVerification = await startPhoneVerification(user);
  if (phoneVerification.required) {
    return { user: toPublicUser(user), phoneVerification };
  }
  const tokens = await issueTokenPair(user, meta);
  return {
    user: toPublicUser(user),
    phoneVerification,
    ...tokens,
  };
};

const loginPassenger = async ({ username, password }, meta = {}) => {
  let user = await User.findOne({
    usernameNormalized: normalizeUsername(username),
  }).select('+passwordHash');

  if (user?.isDeleted) {
    user = null;
  }

  if (!user) {
    throw new ApiError(401, 'بيانات الدخول غير صحيحة');
  }

  const passwordMatches = await bcrypt.compare(password, user.passwordHash);
  if (!passwordMatches) {
    throw new ApiError(401, 'بيانات الدخول غير صحيحة');
  }

  if (user.role !== 'passenger') {
    throw new ApiError(403, 'يمكن لحسابات الركاب فقط تسجيل الدخول من هنا');
  }

  if (user.status !== 'active') {
    throw new ApiError(403, 'الحساب غير مفعّل');
  }

  if (!user.phoneVerified) {
    throw phoneNotVerifiedError(user);
  }

  const tokens = await issueTokenPair(user, meta);
  return { user: toPublicUser(user), ...tokens };
};

const refreshTokens = async (rawRefreshToken, meta) => {
  const tokenHash = hashToken(rawRefreshToken);
  const stored = await RefreshToken.findOneAndUpdate(
    withRoleFilter(
      { tokenHash, revokedAt: null, expiresAt: { $gt: new Date() } },
      'passenger'
    ),
    { $set: { revokedAt: new Date() } },
    { returnDocument: 'before' }
  );

  if (!stored) {
    throw new ApiError(401, 'رمز التجديد غير صالح أو منتهي الصلاحية');
  }

  const user = await User.findById(stored.user);
  if (
    !user ||
    user.isDeleted ||
    user.status !== 'active' ||
    user.role !== 'passenger'
  ) {
    throw new ApiError(401, 'رمز التجديد غير صالح أو منتهي الصلاحية');
  }

  return issueTokenPair(user, meta);
};

const logout = async (rawRefreshToken) => {
  const tokenHash = hashToken(rawRefreshToken);
  await RefreshToken.deleteOne(withRoleFilter({ tokenHash }, 'passenger'));
  return { revoked: true };
};

const logoutAll = async (userId) => {
  const at = new Date();
  await runInTransaction(async (session) => {
    await User.updateOne(
      { _id: userId, role: 'passenger' },
      { $inc: { authRevision: 1 } },
      { session }
    );
    await RefreshToken.updateMany(
      withRoleFilter({ user: userId, revokedAt: null }, 'passenger'),
      { $set: { revokedAt: at } },
      { session }
    );
  });
  return { revokedAll: true };
};

module.exports = {
  registerPassenger,
  loginPassenger,
  refreshTokens,
  logout,
  logoutAll,
};
