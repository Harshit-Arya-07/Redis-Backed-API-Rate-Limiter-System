import mongoose from 'mongoose';
import { config } from '../config/config.js';
import { logger } from '../utils/logger.js';

// Audit log schema for throttle events
const throttleAuditSchema = new mongoose.Schema({
  correlationId: { type: String, required: true, index: true },
  timestamp: { type: Date, default: Date.now, index: true },
  userId: { type: String, index: true },
  ip: { type: String, required: true, index: true },
  route: { type: String, required: true, index: true },
  method: { type: String, required: true },
  userAgent: String,
  limit: Number,
  remaining: Number,
  resetTime: Date,
  blocked: { type: Boolean, default: false },
  strategy: String,
  tier: String,
}, {
  timestamps: true,
});

// TTL index - auto-delete old entries after 30 days
throttleAuditSchema.index({ timestamp: 1 }, { expireAfterSeconds: 2592000 });

export const ThrottleAudit = mongoose.model('ThrottleAudit', throttleAuditSchema);

// User schema with tier information
const userSchema = new mongoose.Schema({
  username: { type: String, required: true, unique: true, index: true },
  email: { type: String, required: true, unique: true },
  password: { type: String, required: true },
  tier: { 
    type: String, 
    enum: ['admin', 'premium', 'standard'], 
    default: 'standard',
    index: true 
  },
  apiKey: { type: String, unique: true, sparse: true },
  createdAt: { type: Date, default: Date.now },
  lastLogin: Date,
});

export const User = mongoose.model('User', userSchema);

// Connect to MongoDB
export async function connectMongoDB() {
  try {
    await mongoose.connect(config.mongodb.uri, {
      serverSelectionTimeoutMS: config.mongodb.timeout,
      maxPoolSize: 10,
      minPoolSize: 2,
    });

    logger.info('MongoDB connected successfully');

    mongoose.connection.on('error', (err) => {
      logger.error('MongoDB connection error', { error: err.message });
    });

    mongoose.connection.on('disconnected', () => {
      logger.warn('MongoDB disconnected');
    });

  } catch (error) {
    logger.error('Failed to connect to MongoDB', { error: error.message });
    throw error;
  }
}

export async function disconnectMongoDB() {
  await mongoose.disconnect();
  logger.info('MongoDB disconnected');
}
