import Redis from 'ioredis';
import { config } from '../config/config.js';
import { logger } from '../utils/logger.js';

class RedisClient {
  constructor() {
    this.client = null;
    this.isConnected = false;
    this.circuitBreakerOpen = false;
    this.failureCount = 0;
    this.lastFailureTime = null;
    this.CIRCUIT_BREAKER_THRESHOLD = 5;
    this.CIRCUIT_BREAKER_TIMEOUT = 30000; // 30 seconds
  }

  async connect() {
    try {
      this.client = new Redis({
        host: config.redis.host,
        port: config.redis.port,
        password: config.redis.password,
        db: config.redis.db,
        retryStrategy: config.redis.retryStrategy,
        maxRetriesPerRequest: 3,
        enableReadyCheck: true,
        lazyConnect: false,
        commandTimeout: config.redis.timeout,
      });

      this.client.on('connect', () => {
        logger.info('Redis client connected');
        this.isConnected = true;
        this.failureCount = 0;
        this.circuitBreakerOpen = false;
      });

      this.client.on('error', (err) => {
        logger.error('Redis connection error', { error: err.message });
        this.handleFailure();
      });

      this.client.on('close', () => {
        logger.warn('Redis connection closed');
        this.isConnected = false;
      });

      await this.client.ping();
      return this.client;
    } catch (error) {
      logger.error('Failed to connect to Redis', { error: error.message });
      this.handleFailure();
      throw error;
    }
  }

  handleFailure() {
    this.failureCount++;
    this.lastFailureTime = Date.now();
    
    if (this.failureCount >= this.CIRCUIT_BREAKER_THRESHOLD) {
      this.circuitBreakerOpen = true;
      logger.warn('Circuit breaker opened for Redis');
      
      setTimeout(() => {
        logger.info('Circuit breaker attempting reset');
        this.circuitBreakerOpen = false;
        this.failureCount = 0;
      }, this.CIRCUIT_BREAKER_TIMEOUT);
    }
  }

  isAvailable() {
    if (this.circuitBreakerOpen) {
      // Check if timeout has passed
      if (Date.now() - this.lastFailureTime > this.CIRCUIT_BREAKER_TIMEOUT) {
        this.circuitBreakerOpen = false;
        this.failureCount = 0;
      } else {
        return false;
      }
    }
    return this.isConnected && this.client && this.client.status === 'ready';
  }

  getClient() {
    return this.client;
  }

  async disconnect() {
    if (this.client) {
      await this.client.quit();
      this.isConnected = false;
    }
  }

  // Lua script for atomic sliding window rate limit check
  async loadScripts() {
    // Sliding window counter
    this.slidingWindowScript = await this.client.defineCommand('slidingWindow', {
      numberOfKeys: 1,
      lua: `
        local key = KEYS[1]
        local limit = tonumber(ARGV[1])
        local window = tonumber(ARGV[2])
        local current_time = tonumber(ARGV[3])
        
        local window_start = current_time - window
        
        -- Remove old entries
        redis.call('ZREMRANGEBYSCORE', key, 0, window_start)
        
        -- Count current entries
        local current = redis.call('ZCARD', key)
        
        if current < limit then
          redis.call('ZADD', key, current_time, current_time)
          redis.call('PEXPIRE', key, window)
          return {1, limit - current - 1, window}
        else
          local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
          local reset_time = tonumber(oldest[2]) + window
          return {0, 0, reset_time - current_time}
        end
      `,
    });

    // Token bucket
    this.tokenBucketScript = await this.client.defineCommand('tokenBucket', {
      numberOfKeys: 1,
      lua: `
        local key = KEYS[1]
        local capacity = tonumber(ARGV[1])
        local refill_rate = tonumber(ARGV[2])
        local requested = tonumber(ARGV[3])
        local current_time = tonumber(ARGV[4])
        local window = tonumber(ARGV[5])
        
        local bucket = redis.call('HMGET', key, 'tokens', 'last_refill')
        local tokens = tonumber(bucket[1])
        local last_refill = tonumber(bucket[2])
        
        if tokens == nil then
          tokens = capacity
          last_refill = current_time
        else
          local elapsed = current_time - last_refill
          local new_tokens = math.floor(elapsed * refill_rate / 1000)
          tokens = math.min(capacity, tokens + new_tokens)
          last_refill = current_time
        end
        
        if tokens >= requested then
          tokens = tokens - requested
          redis.call('HMSET', key, 'tokens', tokens, 'last_refill', last_refill)
          redis.call('PEXPIRE', key, window)
          return {1, tokens, 0}
        else
          return {0, tokens, math.ceil((requested - tokens) / refill_rate * 1000)}
        end
      `,
    });

    logger.info('Redis Lua scripts loaded');
  }
}

export const redisClient = new RedisClient();
