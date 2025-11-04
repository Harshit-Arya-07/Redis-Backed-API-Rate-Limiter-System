import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';

const BASE_URL = 'http://localhost:3000';

describe('Rate Limiter Integration Tests', () => {
  let token = null;
  let userId = null;

  before(async () => {
    // Register and login a test user
    const username = `testuser_${Date.now()}`;
    const registerRes = await fetch(`${BASE_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username,
        email: `${username}@test.com`,
        password: 'testpass123',
        tier: 'standard',
      }),
    });

    assert.strictEqual(registerRes.status, 201, 'Registration should succeed');

    const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username,
        password: 'testpass123',
      }),
    });

    const loginData = await loginRes.json();
    token = loginData.token;
    userId = loginData.user.id;

    assert.ok(token, 'Token should be received');
  });

  it('should return rate limit headers on success', async () => {
    const res = await fetch(`${BASE_URL}/api/data/light`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    assert.strictEqual(res.status, 200);
    assert.ok(res.headers.get('x-ratelimit-limit'), 'Should have limit header');
    assert.ok(res.headers.get('x-ratelimit-remaining'), 'Should have remaining header');
    assert.ok(res.headers.get('x-ratelimit-reset'), 'Should have reset header');
  });

  it('should enforce rate limits and return 429', async () => {
    const limit = 5;
    const responses = [];

    // Make requests until rate limited
    for (let i = 0; i < limit + 2; i++) {
      const res = await fetch(`${BASE_URL}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'test', password: 'test' }),
      });
      responses.push(res.status);
      
      // Small delay to avoid overwhelming
      await new Promise(resolve => setTimeout(resolve, 50));
    }

    const has429 = responses.some(status => status === 429);
    assert.ok(has429, 'Should receive 429 after exceeding limit');
  });

  it('should include retry-after header on 429', async () => {
    // Exhaust limit
    for (let i = 0; i < 6; i++) {
      await fetch(`${BASE_URL}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'test', password: 'test' }),
      });
    }

    const res = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'test', password: 'test' }),
    });

    if (res.status === 429) {
      assert.ok(res.headers.get('retry-after'), 'Should have retry-after header');
    }
  });

  it('should respect tier-based limits', async () => {
    const res = await fetch(`${BASE_URL}/api/data/light`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    const limit = parseInt(res.headers.get('x-ratelimit-limit'));
    assert.ok(limit >= 100, 'Standard tier should have at least 100 req/min');
  });

  it('should work for anonymous users with IP-based limits', async () => {
    const res = await fetch(`${BASE_URL}/api/data/light`);
    
    assert.strictEqual(res.status, 200);
    assert.ok(res.headers.get('x-ratelimit-limit'), 'Anonymous should have rate limits');
  });

  it('should decrement remaining count correctly', async () => {
    const res1 = await fetch(`${BASE_URL}/api/search`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const remaining1 = parseInt(res1.headers.get('x-ratelimit-remaining'));

    await new Promise(resolve => setTimeout(resolve, 100));

    const res2 = await fetch(`${BASE_URL}/api/search`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const remaining2 = parseInt(res2.headers.get('x-ratelimit-remaining'));

    assert.ok(remaining2 < remaining1, 'Remaining should decrease');
  });

  it('should reset after window expires', async function() {
    this.timeout(65000); // 65 second timeout

    // Exhaust a small limit
    const endpoint = `${BASE_URL}/api/search`;
    for (let i = 0; i < 50; i++) {
      await fetch(endpoint, { headers: { Authorization: `Bearer ${token}` } });
    }

    const res1 = await fetch(endpoint, { headers: { Authorization: `Bearer ${token}` } });
    const remaining1 = parseInt(res1.headers.get('x-ratelimit-remaining'));

    console.log('Waiting 61 seconds for window reset...');
    await new Promise(resolve => setTimeout(resolve, 61000));

    const res2 = await fetch(endpoint, { headers: { Authorization: `Bearer ${token}` } });
    const remaining2 = parseInt(res2.headers.get('x-ratelimit-remaining'));

    assert.ok(remaining2 > remaining1, 'Limit should reset after window');
  });
});
