import client from 'prom-client';
import { config } from '../config/config.js';

class Metrics {
  constructor() {
    if (!config.observability.enableMetrics) {
      this.enabled = false;
      return;
    }

    this.enabled = true;
    this.register = new client.Registry();

    // Default metrics (CPU, memory, etc.)
    client.collectDefaultMetrics({ register: this.register });

    // Custom metrics
    this.rateLimitChecks = new client.Histogram({
      name: 'rate_limit_check_duration_ms',
      help: 'Duration of rate limit checks in milliseconds',
      buckets: [1, 5, 10, 25, 50, 100, 250, 500],
      registers: [this.register],
    });

    this.rateLimitAllows = new client.Counter({
      name: 'rate_limit_allows_total',
      help: 'Total number of allowed requests',
      labelNames: ['route', 'tier', 'strategy'],
      registers: [this.register],
    });

    this.rateLimitDenies = new client.Counter({
      name: 'rate_limit_denies_total',
      help: 'Total number of denied requests (429s)',
      labelNames: ['route', 'tier', 'strategy'],
      registers: [this.register],
    });

    this.rateLimitFallbacks = new client.Counter({
      name: 'rate_limit_fallbacks_total',
      help: 'Total number of fallback scenarios (Redis unavailable)',
      registers: [this.register],
    });

    this.redisOperations = new client.Histogram({
      name: 'redis_operation_duration_ms',
      help: 'Duration of Redis operations in milliseconds',
      labelNames: ['operation'],
      buckets: [1, 5, 10, 25, 50, 100, 250, 500],
      registers: [this.register],
    });

    this.httpRequests = new client.Counter({
      name: 'http_requests_total',
      help: 'Total HTTP requests',
      labelNames: ['method', 'route', 'status'],
      registers: [this.register],
    });

    this.httpDuration = new client.Histogram({
      name: 'http_request_duration_ms',
      help: 'HTTP request duration in milliseconds',
      labelNames: ['method', 'route', 'status'],
      buckets: [10, 50, 100, 250, 500, 1000, 2500, 5000],
      registers: [this.register],
    });
  }

  recordRateLimitCheck(durationMs) {
    if (!this.enabled) return;
    this.rateLimitChecks.observe(durationMs);
  }

  recordRateLimitAllow(route, tier, strategy) {
    if (!this.enabled) return;
    this.rateLimitAllows.inc({ route, tier, strategy });
  }

  recordRateLimitDeny(route, tier, strategy) {
    if (!this.enabled) return;
    this.rateLimitDenies.inc({ route, tier, strategy });
  }

  recordRateLimitFallback() {
    if (!this.enabled) return;
    this.rateLimitFallbacks.inc();
  }

  recordRedisOperation(operation, durationMs) {
    if (!this.enabled) return;
    this.redisOperations.observe({ operation }, durationMs);
  }

  recordHttpRequest(method, route, status, durationMs) {
    if (!this.enabled) return;
    this.httpRequests.inc({ method, route, status });
    this.httpDuration.observe({ method, route, status }, durationMs);
  }

  async getMetrics() {
    if (!this.enabled) return '';
    return await this.register.metrics();
  }
}

export const metrics = new Metrics();
