import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { config } from './config/config.js';
import { redisClient } from './db/redis.js';
import { connectMongoDB, disconnectMongoDB } from './db/mongodb.js';
import { optionalAuth } from './middleware/auth.js';
import { rateLimiter } from './middleware/rateLimiter.js';
import { metrics } from './utils/metrics.js';
import { logger } from './utils/logger.js';
import authRoutes from './routes/auth.js';
import apiRoutes from './routes/api.js';
import adminRoutes from './routes/admin.js';

const app = express();

// Trust proxy (for correct IP detection behind load balancer)
app.set('trust proxy', true);

// Security middleware
app.use(helmet());

// CORS configuration
app.use(cors({
  origin: (origin, callback) => {
    if (!origin || config.cors.allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      callback(new Error('Not allowed by CORS'));
    }
  },
  exposedHeaders: ['X-RateLimit-Limit', 'X-RateLimit-Remaining', 'X-RateLimit-Reset', 'Retry-After'],
}));

// Body parsing middleware
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Request logging middleware
app.use((req, res, next) => {
  const startTime = Date.now();
  
  res.on('finish', () => {
    const duration = Date.now() - startTime;
    const logData = {
      method: req.method,
      path: req.path,
      status: res.statusCode,
      duration,
      ip: req.ip,
      userAgent: req.headers['user-agent'],
      correlationId: req.correlationId,
    };

    if (res.statusCode >= 400) {
      logger.warn('HTTP request completed with error', logData);
    } else {
      logger.info('HTTP request completed', logData);
    }

    // Record metrics
    metrics.recordHttpRequest(req.method, req.route?.path || req.path, res.statusCode, duration);
  });

  next();
});

// Optional authentication (applies to all routes)
app.use(optionalAuth);

// Apply rate limiting middleware
app.use(rateLimiter.middleware());

// Routes
app.use('/api/auth', authRoutes);
app.use('/api', apiRoutes);
app.use('/api/admin', adminRoutes);

// Metrics endpoint
app.get('/metrics', async (req, res) => {
  try {
    const metricsData = await metrics.getMetrics();
    res.set('Content-Type', 'text/plain');
    res.send(metricsData);
  } catch (error) {
    logger.error('Failed to retrieve metrics', { error: error.message });
    res.status(500).json({ error: 'Failed to retrieve metrics' });
  }
});

// Root endpoint
app.get('/', (req, res) => {
  res.json({
    name: 'Redis Rate Limiter System',
    version: '1.0.0',
    documentation: '/api/health',
    endpoints: {
      auth: {
        register: 'POST /api/auth/register',
        login: 'POST /api/auth/login',
        me: 'GET /api/auth/me',
      },
      api: {
        health: 'GET /api/health',
        dataLight: 'GET /api/data/light',
        dataHeavy: 'GET /api/data/heavy',
        export: 'GET /api/data/export',
        search: 'GET /api/search',
        status: 'GET /api/ratelimit/status',
      },
      admin: {
        policies: 'GET /api/admin/policies',
        updateTierPolicy: 'PUT /api/admin/policies/tiers/:tier',
        updateRoutePolicy: 'PUT /api/admin/policies/routes',
        addExemption: 'POST /api/admin/exemptions',
        removeExemption: 'DELETE /api/admin/exemptions/:identifier',
        auditLogs: 'GET /api/admin/audit/logs',
        auditStats: 'GET /api/admin/audit/stats',
      },
    },
  });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: 'Endpoint not found' });
});

// Global error handler
app.use((err, req, res, next) => {
  logger.error('Unhandled error', {
    error: err.message,
    stack: err.stack,
    path: req.path,
    method: req.method,
    correlationId: req.correlationId,
  });

  if (err.message === 'Not allowed by CORS') {
    return res.status(403).json({ error: 'CORS policy violation' });
  }

  res.status(500).json({
    error: 'Internal server error',
    correlationId: req.correlationId,
  });
});

// Graceful shutdown handler
async function gracefulShutdown(signal) {
  logger.info(`${signal} received, starting graceful shutdown`);

  try {
    await redisClient.disconnect();
    await disconnectMongoDB();
    logger.info('Graceful shutdown completed');
    process.exit(0);
  } catch (error) {
    logger.error('Error during shutdown', { error: error.message });
    process.exit(1);
  }
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// Start server
async function startServer() {
  try {
    // Connect to Redis
    await redisClient.connect();
    await redisClient.loadScripts();
    
    // Connect to MongoDB
    await connectMongoDB();

    // Start HTTP server
    const server = app.listen(config.server.port, () => {
      logger.info(`Server started on port ${config.server.port}`, {
        env: config.server.env,
        redis: `${config.redis.host}:${config.redis.port}`,
        mongodb: config.mongodb.uri,
      });
    });

    server.on('error', (error) => {
      logger.error('Server error', { error: error.message });
      process.exit(1);
    });

  } catch (error) {
    logger.error('Failed to start server', { error: error.message, stack: error.stack });
    process.exit(1);
  }
}

startServer();
