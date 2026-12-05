'use strict';

const { User } = require('../../models');
const ApiError = require('../../utils/shared/ApiError');
const { paginationMeta } = require('../../utils/shared/pagination');

const USER_FIELDS = 'phone phoneVerified username fullName image.url role status createdAt updatedAt';
const VISIBLE_USERS = { isDeleted: { $ne: true }, status: { $ne: 'deleted' } };

function toAdminUser(user) {
  return {
    id: user._id,
    phone: user.phone,
    phoneVerified: user.phoneVerified ?? true,
    username: user.username,
    fullName: user.fullName,
    image: { url: user.image?.url ?? null },
    role: user.role,
    status: user.status,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

async function listUsers({ page, limit, role, status, search }) {
  const filter = { ...VISIBLE_USERS };
  if (role) filter.role = role;
  if (status) filter.status = status;
  if (search) {
    const literalSearch = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = ['fullName', 'username', 'phone'].map((field) => ({
      [field]: { $regex: literalSearch, $options: 'i' },
    }));
  }
  const [users, total] = await Promise.all([
    User.find(filter).select(USER_FIELDS).sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit).limit(limit).lean(),
    User.countDocuments(filter),
  ]);
  return { users: users.map(toAdminUser), pagination: paginationMeta({ page, limit, total }) };
}

async function getUser(userId) {
  const user = await User.findOne({ ...VISIBLE_USERS, _id: userId }).select(USER_FIELDS).lean();
  if (!user) throw new ApiError(404, 'المستخدم غير موجود', { code: 'USER_NOT_FOUND' });
  return toAdminUser(user);
}

module.exports = { listUsers, getUser };
