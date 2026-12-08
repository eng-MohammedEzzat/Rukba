'use strict';

const mongoose = require('mongoose');
const logger = require('../utils/shared/logger');

const MAX_RETRIES = 5;
const RETRY_DELAY_MS = 2000;

let isConnected = false;

mongoose.connection.on('connected', () => logger.info('Database connected'));
mongoose.connection.on('disconnected', () => logger.info('Database disconnected'));
mongoose.connection.on('error', (err) => {
  if (isConnected) logger.error('Database connection error', err);
});

async function connectDb(attempt = 1) {
  if (isConnected) {
    return mongoose.connection;
  }

  const mongodbUri = process.env.MONGODB_URI;
  if (!mongodbUri || !String(mongodbUri).trim()) {
    const err = new Error('Missing required environment variable: MONGODB_URI');
    logger.error('Database configuration missing', err, { variable: 'MONGODB_URI' });
    throw err;
  }

  try {
    mongoose.set('strictQuery', true);
    await mongoose.connect(mongodbUri.trim());
    isConnected = true;
    return mongoose.connection;
  } catch (err) {
    logger.error('Database connection failed', err, {
      attempt,
      maxAttempts: MAX_RETRIES,
      retrying: attempt < MAX_RETRIES,
    });
    if (attempt >= MAX_RETRIES) {
      throw err;
    }
    await sleep(RETRY_DELAY_MS * attempt);
    return connectDb(attempt + 1);
  }
}

async function closeDb() {
  if (!isConnected) {
    return;
  }
  await mongoose.connection.close();
  isConnected = false;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

module.exports = { connectDb, closeDb };
