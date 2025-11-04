import dotenv from 'dotenv';

dotenv.config();

export const config = {
  server: {
    port: parseInt(process.env.PORT, 10) || 3000,
    env: process.env.NODE_ENV || 'development',
  },
  redis: {
    host: process.env.REDIS_HOST || 'localhost',
    port: parseInt(process.env.REDIS_PORT, 10) || 6379,
    password: process.env.REDIS_PASSWORD || undefined,
    db: parseInt(process.env.REDIS_DB, 10) || 0,
    timeout: parseInt(process.env.REDIS_TIMEOUT, 10) || 5000,
    retryStrategy: (times) => {
      const delay = Math.min(times * 50, 2000);
      return delay;
    },
  },
  mongodb: {
    uri: process.env.MONGODB_URI || 'mongodb://localhost:27017/rate_limiter',
    timeout: parseInt(process.env.MONGODB_TIMEOUT, 10) || 10000,
  },
  jwt: {
    secret: process.env.JWT_SECRET || 'default-secret-change-me',
    expiresIn: process.env.JWT_EXPIRES_IN || '24h',
  },
  admin: {
    apiKey: process.env.ADMIN_API_KEY || 'admin-secret',
  },
  rateLimit: {
    default: {
      limit: parseInt(process.env.DEFAULT_RATE_LIMIT, 10) || 100,
      windowMs: parseInt(process.env.DEFAULT_WINDOW_MS, 10) || 60000, // 1 minute
    },
    strategies: {
      slidingWindow: 'SLIDING_WINDOW',
      tokenBucket: 'TOKEN_BUCKET',
    },
  },
  observability: {
    enableMetrics: process.env.ENABLE_METRICS === 'true',
    auditSampleRate: parseFloat(process.env.AUDIT_SAMPLE_RATE) || 0.1,
  },
  cors: {
    allowedOrigins: process.env.ALLOWED_ORIGINS?.split(',') || ['http://localhost:3000', 'http://localhost:5173'],
  },
};
