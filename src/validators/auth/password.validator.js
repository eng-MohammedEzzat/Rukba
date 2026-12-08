'use strict';

const { z } = require('../../config/zod');
const { phone, otpCode } = require('./phoneVerification.validator');

const newPassword = z.string().min(8, 'يجب أن تتكون كلمة المرور من 8 أحرف على الأقل').max(128);

const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'كلمة المرور الحالية مطلوبة').max(128),
    newPassword,
  })
  .strict();

const otpResetPasswordSchema = z.object({ phone, code: otpCode, newPassword }).strict();

module.exports = {
  changePasswordSchema,
  otpResetPasswordSchema,
};
