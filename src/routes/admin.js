import express from 'express';
import { body, validationResult } from 'express-validator';
import { 
  rateLimitPolicies, 
  updatePolicy, 
  addExemption, 
  removeExemption,
  isExempt 
} from '../config/policies.js';
import { requireAdmin } from '../middleware/auth.js';
import { getAuditLogs, getAuditStats } from '../services/auditService.js';
import { logger } from '../utils/logger.js';

const router = express.Router();

// Apply admin auth to all routes
router.use(requireAdmin);

// Get all policies
router.get('/policies', (req, res) => {
  res.json({
    tiers: rateLimitPolicies.tiers,
    routes: rateLimitPolicies.routes,
    global: rateLimitPolicies.global,
  });
});

// Update tier policy
router.put('/policies/tiers/:tier',
  [
    body('limit').optional().isInt({ min: 1 }),
    body('windowMs').optional().isInt({ min: 1000 }),
    body('burstLimit').optional().isInt({ min: 1 }),
  ],
  (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const { tier } = req.params;
      const policy = req.body;

      if (!rateLimitPolicies.tiers[tier]) {
        return res.status(404).json({ error: 'Tier not found' });
      }

      updatePolicy(`tiers.${tier}`, policy);
      
      logger.info('Tier policy updated', { tier, policy });

      res.json({
        message: 'Tier policy updated',
        tier,
        policy: rateLimitPolicies.tiers[tier],
      });
    } catch (error) {
      logger.error('Failed to update tier policy', { error: error.message });
      res.status(500).json({ error: 'Failed to update policy' });
    }
  }
);

// Update route policy
router.put('/policies/routes',
  [
    body('route').notEmpty(),
    body('limit').optional().isInt({ min: 1 }),
    body('windowMs').optional().isInt({ min: 1000 }),
    body('strategy').optional().isIn(['SLIDING_WINDOW', 'TOKEN_BUCKET']),
    body('burstLimit').optional().isInt({ min: 1 }),
  ],
  (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const { route, ...policy } = req.body;

      updatePolicy(`routes.${route}`, policy);
      
      logger.info('Route policy updated', { route, policy });

      res.json({
        message: 'Route policy updated',
        route,
        policy: rateLimitPolicies.routes[route],
      });
    } catch (error) {
      logger.error('Failed to update route policy', { error: error.message });
      res.status(500).json({ error: 'Failed to update policy' });
    }
  }
);

// Add exemption
router.post('/exemptions',
  [
    body('identifier').notEmpty(),
    body('expiresAt').optional().isISO8601(),
  ],
  (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const { identifier, expiresAt } = req.body;
      const expiry = expiresAt ? new Date(expiresAt).getTime() : undefined;

      addExemption(identifier, expiry);
      
      logger.info('Exemption added', { identifier, expiresAt: expiry });

      res.json({
        message: 'Exemption added',
        identifier,
        expiresAt: expiry ? new Date(expiry).toISOString() : 'Never',
      });
    } catch (error) {
      logger.error('Failed to add exemption', { error: error.message });
      res.status(500).json({ error: 'Failed to add exemption' });
    }
  }
);

// Remove exemption
router.delete('/exemptions/:identifier', (req, res) => {
  try {
    const { identifier } = req.params;

    removeExemption(identifier);
    
    logger.info('Exemption removed', { identifier });

    res.json({
      message: 'Exemption removed',
      identifier,
    });
  } catch (error) {
    logger.error('Failed to remove exemption', { error: error.message });
    res.status(500).json({ error: 'Failed to remove exemption' });
  }
});

// List exemptions
router.get('/exemptions', (req, res) => {
  try {
    const exemptions = [];
    for (const [identifier, data] of rateLimitPolicies.exemptions.entries()) {
      exemptions.push({
        identifier,
        expiresAt: new Date(data.expiresAt).toISOString(),
        isActive: isExempt(identifier),
      });
    }

    res.json({ exemptions });
  } catch (error) {
    logger.error('Failed to list exemptions', { error: error.message });
    res.status(500).json({ error: 'Failed to list exemptions' });
  }
});

// Get audit logs
router.get('/audit/logs', async (req, res) => {
  try {
    const { userId, ip, route, blocked, tier, startDate, endDate, page = 1, limit = 100 } = req.query;
    
    const filters = {};
    if (userId) filters.userId = userId;
    if (ip) filters.ip = ip;
    if (route) filters.route = route;
    if (blocked !== undefined) filters.blocked = blocked === 'true';
    if (tier) filters.tier = tier;
    if (startDate) filters.startDate = startDate;
    if (endDate) filters.endDate = endDate;

    const skip = (parseInt(page) - 1) * parseInt(limit);
    const result = await getAuditLogs(filters, parseInt(limit), skip);

    res.json(result);
  } catch (error) {
    logger.error('Failed to retrieve audit logs', { error: error.message });
    res.status(500).json({ error: 'Failed to retrieve audit logs' });
  }
});

// Get audit stats
router.get('/audit/stats', async (req, res) => {
  try {
    const { userId, route, startDate, endDate } = req.query;
    
    const filters = {};
    if (userId) filters.userId = userId;
    if (route) filters.route = route;
    if (startDate) filters.startDate = startDate;
    if (endDate) filters.endDate = endDate;

    const stats = await getAuditStats(filters);

    res.json(stats);
  } catch (error) {
    logger.error('Failed to retrieve audit stats', { error: error.message });
    res.status(500).json({ error: 'Failed to retrieve audit stats' });
  }
});

export default router;
