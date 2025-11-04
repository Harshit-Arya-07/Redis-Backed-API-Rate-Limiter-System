import jwt from 'jsonwebtoken';
import { config } from '../config/config.js';
import { User } from '../db/mongodb.js';
import { logger } from '../utils/logger.js';

// Optional authentication - extracts user if token exists, but doesn't block
export function optionalAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    const apiKey = req.headers['x-api-key'];

    // Check API key first
    if (apiKey) {
      User.findOne({ apiKey })
        .then(user => {
          if (user) {
            req.user = {
              id: user._id.toString(),
              sub: user._id.toString(),
              username: user.username,
              tier: user.tier,
              authType: 'apikey',
            };
          }
          next();
        })
        .catch(err => {
          logger.error('API key lookup failed', { error: err.message });
          next();
        });
      return;
    }

    // Check JWT token
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.substring(7);
      
      try {
        const decoded = jwt.verify(token, config.jwt.secret);
        req.user = {
          ...decoded,
          authType: 'jwt',
        };
      } catch (err) {
        logger.debug('Invalid JWT token', { error: err.message });
      }
    }

    next();
  } catch (error) {
    logger.error('Auth middleware error', { error: error.message });
    next();
  }
}

// Required authentication - blocks if no valid token
export function requireAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    const apiKey = req.headers['x-api-key'];

    // Check API key first
    if (apiKey) {
      User.findOne({ apiKey })
        .then(user => {
          if (!user) {
            return res.status(401).json({ error: 'Invalid API key' });
          }
          req.user = {
            id: user._id.toString(),
            sub: user._id.toString(),
            username: user.username,
            tier: user.tier,
            authType: 'apikey',
          };
          next();
        })
        .catch(err => {
          logger.error('API key lookup failed', { error: err.message });
          res.status(500).json({ error: 'Authentication failed' });
        });
      return;
    }

    // Check JWT token
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }

    const token = authHeader.substring(7);
    const decoded = jwt.verify(token, config.jwt.secret);
    req.user = {
      ...decoded,
      authType: 'jwt',
    };
    
    next();
  } catch (error) {
    if (error.name === 'JsonWebTokenError') {
      return res.status(401).json({ error: 'Invalid token' });
    }
    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({ error: 'Token expired' });
    }
    logger.error('Auth middleware error', { error: error.message });
    res.status(500).json({ error: 'Authentication failed' });
  }
}

// Admin authentication
export function requireAdmin(req, res, next) {
  const apiKey = req.headers['x-admin-key'];
  
  if (!apiKey || apiKey !== config.admin.apiKey) {
    return res.status(403).json({ error: 'Admin access required' });
  }
  
  next();
}
