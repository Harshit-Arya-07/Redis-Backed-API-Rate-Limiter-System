import express from 'express';
import { logger } from '../utils/logger.js';

const router = express.Router();

// Health check
router.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  });
});

// Light endpoint
router.get('/data/light', (req, res) => {
  res.json({
    message: 'Light data endpoint',
    data: { id: 1, value: 'Sample data' },
    user: req.user ? { id: req.user.id, tier: req.user.tier } : null,
  });
});

// Heavy endpoint (simulated)
router.get('/data/heavy', async (req, res) => {
  // Simulate heavy processing
  await new Promise(resolve => setTimeout(resolve, 100));
  
  res.json({
    message: 'Heavy data endpoint',
    data: {
      computedValue: Math.random() * 1000,
      timestamp: Date.now(),
    },
    user: req.user ? { id: req.user.id, tier: req.user.tier } : null,
  });
});

// Export endpoint
router.get('/data/export', async (req, res) => {
  // Simulate data export
  await new Promise(resolve => setTimeout(resolve, 200));
  
  const exportData = Array.from({ length: 100 }, (_, i) => ({
    id: i + 1,
    value: Math.random() * 100,
  }));

  res.json({
    message: 'Data exported',
    count: exportData.length,
    data: exportData,
  });
});

// Search endpoint
router.get('/search', (req, res) => {
  const { q = '' } = req.query;
  
  const results = [
    { id: 1, title: `Result for ${q}`, score: 0.95 },
    { id: 2, title: `Another result for ${q}`, score: 0.87 },
    { id: 3, title: `Third result for ${q}`, score: 0.75 },
  ];

  res.json({
    query: q,
    results,
    count: results.length,
  });
});

// Test burst endpoint
router.post('/test/burst', (req, res) => {
  res.json({
    message: 'Burst test endpoint',
    timestamp: Date.now(),
    headers: {
      limit: res.getHeader('X-RateLimit-Limit'),
      remaining: res.getHeader('X-RateLimit-Remaining'),
      reset: res.getHeader('X-RateLimit-Reset'),
    },
  });
});

// Current rate limit status
router.get('/ratelimit/status', (req, res) => {
  res.json({
    headers: {
      limit: res.getHeader('X-RateLimit-Limit'),
      remaining: res.getHeader('X-RateLimit-Remaining'),
      reset: res.getHeader('X-RateLimit-Reset'),
      retryAfter: res.getHeader('Retry-After'),
    },
    user: req.user ? {
      id: req.user.id,
      tier: req.user.tier,
      username: req.user.username,
    } : null,
  });
});

export default router;
