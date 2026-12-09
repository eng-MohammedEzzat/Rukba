'use strict';

/**
 * Must load before any src/ module that reads process.env.
 * dotenv does not override keys already set on process.env.
 */
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'silent';
process.env.MONGODB_URI =
  process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/rukba-test';
process.env.JWT_ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET || 'test-access-secret-min-32-chars!!!!';
process.env.JWT_REFRESH_SECRET =
  process.env.JWT_REFRESH_SECRET || 'test-refresh-secret-min-32-chars!!!';
process.env.QR_SECRET =
  process.env.QR_SECRET || 'test-qr-secret-min-32-chars!!!!!!!!';
process.env.JWT_ACCESS_EXPIRES = process.env.JWT_ACCESS_EXPIRES || '15m';
process.env.JWT_REFRESH_EXPIRES = process.env.JWT_REFRESH_EXPIRES || '7d';
process.env.QR_TTL_MINUTES = process.env.QR_TTL_MINUTES || '1440';
process.env.TRUST_PROXY = process.env.TRUST_PROXY || 'false';
process.env.DEFAULT_PHONE_REGION = process.env.DEFAULT_PHONE_REGION || 'PS';
process.env.PHONE_VERIFICATION_ENABLED = process.env.PHONE_VERIFICATION_ENABLED || 'false';
process.env.FIXED_OTP_CODE = process.env.FIXED_OTP_CODE || '111111';
process.env.WALLET_INITIAL_BALANCE_MINOR =
  process.env.WALLET_INITIAL_BALANCE_MINOR || '10000000';
