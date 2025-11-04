import { v4 as uuidv4 } from 'uuid';
import { redisClient } from '../db/redis.js';
import { rateLimitPolicies, isExempt } from '../config/policies.js';
import { logger } from '../utils/logger.js';
import { metrics } from '../utils/metrics.js';
import { auditThrottle } from '../services/auditService.js';
import { config } from '../config/config.js';

export class RateLimiter {
  constructor() {
    this.fallbackAllowed = true; // Allow requests when Redis is down
  }

  async checkLimit(key, policy, strategy = 'SLIDING_WINDOW') {
    const client = redisClient.getClient();
    const currentTime = Date.now();
    const { limit, windowMs, burstLimit } = policy;
    
    try {
      let result;
      
      if (strategy === 'TOKEN_BUCKET') {
        const refillRate = (burstLimit || limit) / (windowMs / 1000); // tokens per second
        result = await client.tokenBucket(
          key,
          burstLimit || limit,
          refillRate,
          1, // tokens requested
          currentTime,
          windowMs * 2 // keep bucket alive longer
        );
      } else {
        // SLIDING_WINDOW (default)
        result = await client.slidingWindow(
          key,
          limit,
          windowMs,
          currentTime
        );
      }

      const [allowed, remaining, resetMs] = result;
      
      return {
        allowed: Boolean(allowed),
        remaining: Math.max(0, remaining),
        resetTime: allowed ? Date.now() + windowMs : Date.now() + resetMs,
        limit,
      };
    } catch (error) {
      logger.error('Rate limit check failed', { 
        key, 
        error: error.message,
        strategy 
      });
      
      // Fallback: allow request if Redis fails
      return {
        allowed: this.fallbackAllowed,
        remaining: limit,
        resetTime: Date.now() + windowMs,
        limit,
        fallback: true,
      };
    }
  }

  getPolicy(route, userTier) {
    // Check route-specific policy first
    const routePolicy = rateLimitPolicies.routes[route];
    if (routePolicy) {
      return {
        ...routePolicy,
        tier: userTier,
      };
    }

    // Fall back to tier-based policy
    const tierPolicy = rateLimitPolicies.tiers[userTier] || rateLimitPolicies.tiers.standard;
    return {
      ...tierPolicy,
      tier: userTier,
    };
  }

  middleware() {
    return async (req, res, next) => {
      const startTime = Date.now();
      const correlationId = req.headers['x-correlation-id'] || uuidv4();
      req.correlationId = correlationId;

      try {
        // Extract identity
        const userId = req.user?.id || req.user?.sub;
        const userTier = req.user?.tier || 'anonymous';
        const ip = req.ip || req.connection.remoteAddress;
        const route = req.route?.path || req.path;
        
        // Check exemptions
        if (userId && isExempt(userId)) {
          logger.debug('User is exempt from rate limiting', { userId, correlationId });
          return next();
        }

        if (isExempt(ip)) {
          logger.debug('IP is exempt from rate limiting', { ip, correlationId });
          return next();
        }

        // Check Redis availability
        if (!redisClient.isAvailable()) {
          logger.warn('Redis unavailable, using fallback', { correlationId });
          metrics.recordRateLimitFallback();
          return next(); // Allow request
        }

        // Get policy
        const policy = this.getPolicy(route, userTier);
        const strategy = policy.strategy || config.rateLimit.strategies.slidingWindow;

        // Build rate limit key
        const identifier = userId || ip;
        const rateLimitKey = `ratelimit:${route}:${identifier}`;

        // Check global IP limit (DDoS protection)
        const globalKey = `ratelimit:global:${ip}`;
        const globalCheck = await this.checkLimit(
          globalKey, 
          rateLimitPolicies.global.perIp,
          'SLIDING_WINDOW'
        );

        if (!globalCheck.allowed) {
          logger.warn('Global IP rate limit exceeded', {
            ip,
            route,
            correlationId,
          });
          
          metrics.recordRateLimitDeny(route, 'global', strategy);
          await auditThrottle({
            correlationId,
            userId,
            ip,
            route,
            method: req.method,
            userAgent: req.headers['user-agent'],
            limit: globalCheck.limit,
            remaining: 0,
            resetTime: new Date(globalCheck.resetTime),
            blocked: true,
            strategy: 'SLIDING_WINDOW',
            tier: 'global',
          });

          return this.sendRateLimitResponse(res, globalCheck, true);
        }

        // Check route/user specific limit
        const limitCheck = await this.checkLimit(rateLimitKey, policy, strategy);

        // Set rate limit headers
        this.setRateLimitHeaders(res, limitCheck);

        // Record metrics
        const latency = Date.now() - startTime;
        metrics.recordRateLimitCheck(latency);

        if (limitCheck.allowed) {
          metrics.recordRateLimitAllow(route, userTier, strategy);
          
          // Sample audit logging
          if (Math.random() < config.observability.auditSampleRate) {
            await auditThrottle({
              correlationId,
              userId,
              ip,
              route,
              method: req.method,
              userAgent: req.headers['user-agent'],
              limit: limitCheck.limit,
              remaining: limitCheck.remaining,
              resetTime: new Date(limitCheck.resetTime),
              blocked: false,
              strategy,
              tier: userTier,
            });
          }

          return next();
        } else {
          metrics.recordRateLimitDeny(route, userTier, strategy);
          
          // Always audit denials
          await auditThrottle({
            correlationId,
            userId,
            ip,
            route,
            method: req.method,
            userAgent: req.headers['user-agent'],
            limit: limitCheck.limit,
            remaining: 0,
            resetTime: new Date(limitCheck.resetTime),
            blocked: true,
            strategy,
            tier: userTier,
          });

          logger.info('Rate limit exceeded', {
            correlationId,
            userId,
            ip,
            route,
            tier: userTier,
            limit: limitCheck.limit,
          });

          return this.sendRateLimitResponse(res, limitCheck, true);
        }
      } catch (error) {
        logger.error('Rate limiter middleware error', {
          error: error.message,
          stack: error.stack,
          correlationId,
        });
        
        // Fail open - allow request on error
        return next();
      }
    };
  }

  setRateLimitHeaders(res, limitCheck) {
    res.setHeader('X-RateLimit-Limit', limitCheck.limit);
    res.setHeader('X-RateLimit-Remaining', limitCheck.remaining);
    res.setHeader('X-RateLimit-Reset', new Date(limitCheck.resetTime).toISOString());
    
    const retryAfterSeconds = Math.ceil((limitCheck.resetTime - Date.now()) / 1000);
    res.setHeader('Retry-After', Math.max(1, retryAfterSeconds));
  }

  sendRateLimitResponse(res, limitCheck, isBlocked = false) {
    const retryAfterSeconds = Math.ceil((limitCheck.resetTime - Date.now()) / 1000);
    
    return res.status(429).json({
      error: 'Too Many Requests',
      message: 'Rate limit exceeded. Please retry after the specified time.',
      limit: limitCheck.limit,
      remaining: 0,
      resetTime: new Date(limitCheck.resetTime).toISOString(),
      retryAfter: Math.max(1, retryAfterSeconds),
    });
  }
}

export const rateLimiter = new RateLimiter();
