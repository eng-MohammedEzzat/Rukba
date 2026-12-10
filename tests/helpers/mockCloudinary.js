'use strict';

const crypto = require('crypto');

/** Disposable E2E artifact storage substitute; installed before the app loads. */
function installMockCloudinary() {
  const cloudinary = require('../../src/utils/shared/cloudinary');
  cloudinary.uploadUserImage = async (buffer, { userId }) => ({
    url: `https://e2e.invalid/users/${userId}/${crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 12)}.png`,
    publicId: `e2e/users/${userId}`,
  });
  cloudinary.deleteUserImage = async () => ({ result: 'ok' });
  cloudinary.uploadTicketQr = async (_buffer, { ticketId }) => ({
    url: `https://e2e.invalid/tickets/${ticketId}.png`,
    publicId: `e2e/tickets/${ticketId}`,
  });
  cloudinary.deleteImage = async () => ({ result: 'ok' });
  cloudinary.ticketQrDownloadUrl = (publicId) =>
    `https://e2e.invalid/download/${encodeURIComponent(publicId)}.png`;
}

module.exports = installMockCloudinary;
