'use strict';

const { parsePhoneNumberFromString } = require('libphonenumber-js');
const ApiError = require('../shared/ApiError');

function normalizePhone(rawPhone) {
  const trimmed = String(rawPhone ?? '').trim();
  let candidate = trimmed.replace(/[\s-]/g, '');
  if (candidate.startsWith('00')) {
    candidate = `+${candidate.slice(2)}`;
  }

  const region = (process.env.DEFAULT_PHONE_REGION || 'PS').toUpperCase();
  const parsed = parsePhoneNumberFromString(candidate, region);
  if (!parsed || !parsed.isValid()) {
    throw new ApiError(400, 'رقم الهاتف غير صالح', { field: 'phone' });
  }

  return parsed.format('E.164');
}

module.exports = { normalizePhone };
