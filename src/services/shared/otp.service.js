'use strict';

const crypto = require('crypto');

function fixedOtpCode() {
  const raw = process.env.FIXED_OTP_CODE;
  const code = raw === undefined ? '111111' : String(raw).trim();
  if (!/^\d{6}$/.test(code)) {
    throw new Error('FIXED_OTP_CODE must be exactly 6 digits');
  }
  return code;
}

/** True when the code equals the fixed OTP (`FIXED_OTP_CODE`) used for phone verification and password reset. */
function isValidOtp(code) {
  const given = Buffer.from(String(code));
  const expected = Buffer.from(fixedOtpCode());
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

module.exports = { isValidOtp };
