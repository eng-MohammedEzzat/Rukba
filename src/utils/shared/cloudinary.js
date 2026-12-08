'use strict';

const { v2: cloudinary } = require('cloudinary');
const ApiError = require('./ApiError');

let configured = false;

function ensureConfigured() {
  if (configured) return;

  const cloudName = process.env.CLOUDINARY_CLOUD_NAME || '';
  const apiKey = process.env.CLOUDINARY_API_KEY || '';
  const apiSecret = process.env.CLOUDINARY_API_SECRET || '';
  if (!cloudName || !apiKey || !apiSecret) {
    throw new ApiError(
      500,
      'خدمة رفع الصور (Cloudinary) غير مهيّأة. يرجى ضبط CLOUDINARY_CLOUD_NAME و CLOUDINARY_API_KEY و CLOUDINARY_API_SECRET.'
    );
  }

  cloudinary.config({
    cloud_name: cloudName,
    api_key: apiKey,
    api_secret: apiSecret,
    secure: true,
  });
  configured = true;
}

/**
 * Upload an image buffer to Cloudinary.
 * @returns {{ url: string, publicId: string }}
 */
function uploadImage(buffer, { folder, type = 'upload', transformation } = {}) {
  ensureConfigured();

  return new Promise((resolve, reject) => {
    const options = {
      folder,
      resource_type: 'image',
      type,
      overwrite: true,
    };
    if (transformation) {
      options.transformation = transformation;
    }

    const stream = cloudinary.uploader.upload_stream(options, (err, result) => {
      if (err) {
        reject(new ApiError(502, 'تعذّر رفع الصورة', err.message));
        return;
      }
      resolve({
        url: result.secure_url,
        publicId: result.public_id,
      });
    });
    stream.end(buffer);
  });
}

async function deleteImage(publicId, { type = 'upload' } = {}) {
  if (!publicId) return null;
  ensureConfigured();
  return cloudinary.uploader.destroy(publicId, {
    resource_type: 'image',
    type,
  });
}

function uploadUserImage(buffer, { userId, folder = 'rukba/users' } = {}) {
  return uploadImage(buffer, {
    folder: userId ? `${folder}/${userId}` : folder,
    type: 'upload',
    transformation: [{ width: 400, height: 400, crop: 'fill', gravity: 'auto' }],
  });
}

async function deleteUserImage(publicId) {
  return deleteImage(publicId, { type: 'upload' });
}

function uploadTicketQr(buffer, { ticketId }) {
  if (!ticketId) {
    throw new ApiError(500, 'معرّف التذكرة مطلوب لرفع رمز QR');
  }
  return uploadImage(buffer, {
    folder: `rukba/tickets/qr/${ticketId}`,
    type: 'authenticated',
  });
}

/**
 * Short-lived signed download URL for an authenticated ticket QR.
 */
function ticketQrDownloadUrl(publicId, { ttlSeconds = 300 } = {}) {
  ensureConfigured();
  if (!publicId) {
    throw new ApiError(404, 'صورة رمز QR غير متوفرة');
  }
  const expiresAt = Math.floor(Date.now() / 1000) + ttlSeconds;
  return cloudinary.utils.private_download_url(publicId, 'png', {
    type: 'authenticated',
    expires_at: expiresAt,
  });
}

module.exports = {
  deleteImage,
  uploadUserImage,
  deleteUserImage,
  uploadTicketQr,
  ticketQrDownloadUrl,
};
