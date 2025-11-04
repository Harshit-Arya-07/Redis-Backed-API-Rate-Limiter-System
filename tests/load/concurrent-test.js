import { performance } from 'perf_hooks';

const BASE_URL = 'http://localhost:3000';
const CONCURRENT_USERS = 10;
const REQUESTS_PER_USER = 20;

async function registerUser(username) {
  const res = await fetch(`${BASE_URL}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username,
      email: `${username}@loadtest.com`,
      password: 'loadtest123',
      tier: 'standard',
    }),
  });

  if (!res.ok) {
    console.error(`Failed to register ${username}:`, await res.text());
    return null;
  }

  const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password: 'loadtest123' }),
  });

  const data = await loginRes.json();
  return data.token;
}

async function makeRequests(token, userId, count) {
  const results = {
    userId,
    total: count,
    success: 0,
    rateLimited: 0,
    errors: 0,
    latencies: [],
  };

  for (let i = 0; i < count; i++) {
    const start = performance.now();
    
    try {
      const res = await fetch(`${BASE_URL}/api/data/light`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      const latency = performance.now() - start;
      results.latencies.push(latency);

      if (res.status === 200) {
        results.success++;
      } else if (res.status === 429) {
        results.rateLimited++;
      } else {
        results.errors++;
      }
    } catch (err) {
      results.errors++;
      console.error(`Request error for user ${userId}:`, err.message);
    }

    // Small delay between requests
    await new Promise(resolve => setTimeout(resolve, 50));
  }

  // Calculate p95 latency
  results.latencies.sort((a, b) => a - b);
  const p95Index = Math.floor(results.latencies.length * 0.95);
  results.p95Latency = results.latencies[p95Index];
  results.avgLatency = results.latencies.reduce((a, b) => a + b, 0) / results.latencies.length;

  return results;
}

async function runLoadTest() {
  console.log(`\n🚀 Starting Load Test`);
  console.log(`   Users: ${CONCURRENT_USERS}`);
  console.log(`   Requests per user: ${REQUESTS_PER_USER}`);
  console.log(`   Total requests: ${CONCURRENT_USERS * REQUESTS_PER_USER}\n`);

  const startTime = performance.now();

  // Register users
  console.log('📝 Registering users...');
  const tokens = [];
  for (let i = 0; i < CONCURRENT_USERS; i++) {
    const username = `loadtest_${Date.now()}_${i}`;
    const token = await registerUser(username);
    if (token) {
      tokens.push({ token, userId: i + 1 });
    }
  }

  console.log(`✅ Registered ${tokens.length} users\n`);

  // Run concurrent load test
  console.log('🔥 Sending concurrent requests...');
  const promises = tokens.map(({ token, userId }) =>
    makeRequests(token, userId, REQUESTS_PER_USER)
  );

  const results = await Promise.all(promises);
  const totalTime = performance.now() - startTime;

  // Aggregate results
  const aggregate = {
    totalRequests: results.reduce((sum, r) => sum + r.total, 0),
    successfulRequests: results.reduce((sum, r) => sum + r.success, 0),
    rateLimitedRequests: results.reduce((sum, r) => sum + r.rateLimited, 0),
    errorRequests: results.reduce((sum, r) => sum + r.errors, 0),
    allLatencies: results.flatMap(r => r.latencies),
  };

  aggregate.allLatencies.sort((a, b) => a - b);
  const p95Index = Math.floor(aggregate.allLatencies.length * 0.95);
  const p99Index = Math.floor(aggregate.allLatencies.length * 0.99);

  aggregate.avgLatency = aggregate.allLatencies.reduce((a, b) => a + b, 0) / aggregate.allLatencies.length;
  aggregate.p95Latency = aggregate.allLatencies[p95Index];
  aggregate.p99Latency = aggregate.allLatencies[p99Index];
  aggregate.minLatency = aggregate.allLatencies[0];
  aggregate.maxLatency = aggregate.allLatencies[aggregate.allLatencies.length - 1];

  // Print results
  console.log('\n' + '='.repeat(60));
  console.log('📊 LOAD TEST RESULTS');
  console.log('='.repeat(60));
  console.log(`\nTotal Duration: ${(totalTime / 1000).toFixed(2)}s`);
  console.log(`Requests: ${aggregate.totalRequests}`);
  console.log(`  ✅ Successful: ${aggregate.successfulRequests} (${((aggregate.successfulRequests / aggregate.totalRequests) * 100).toFixed(1)}%)`);
  console.log(`  ⛔ Rate Limited: ${aggregate.rateLimitedRequests} (${((aggregate.rateLimitedRequests / aggregate.totalRequests) * 100).toFixed(1)}%)`);
  console.log(`  ❌ Errors: ${aggregate.errorRequests} (${((aggregate.errorRequests / aggregate.totalRequests) * 100).toFixed(1)}%)`);
  
  console.log(`\nLatency Statistics:`);
  console.log(`  Min: ${aggregate.minLatency.toFixed(2)}ms`);
  console.log(`  Avg: ${aggregate.avgLatency.toFixed(2)}ms`);
  console.log(`  P95: ${aggregate.p95Latency.toFixed(2)}ms`);
  console.log(`  P99: ${aggregate.p99Latency.toFixed(2)}ms`);
  console.log(`  Max: ${aggregate.maxLatency.toFixed(2)}ms`);

  console.log(`\nThroughput: ${(aggregate.totalRequests / (totalTime / 1000)).toFixed(2)} req/s`);

  console.log('\n' + '='.repeat(60));

  // Check assertions
  const rateLimitingWorking = aggregate.rateLimitedRequests > 0;
  const lowErrorRate = (aggregate.errorRequests / aggregate.totalRequests) < 0.05;
  const acceptableLatency = aggregate.p95Latency < 500;

  console.log('\n✅ Test Assertions:');
  console.log(`  Rate limiting enforced: ${rateLimitingWorking ? '✅ PASS' : '❌ FAIL'}`);
  console.log(`  Error rate < 5%: ${lowErrorRate ? '✅ PASS' : '❌ FAIL'}`);
  console.log(`  P95 latency < 500ms: ${acceptableLatency ? '✅ PASS' : '❌ FAIL'}`);

  if (rateLimitingWorking && lowErrorRate && acceptableLatency) {
    console.log('\n🎉 Load test PASSED!\n');
    process.exit(0);
  } else {
    console.log('\n❌ Load test FAILED!\n');
    process.exit(1);
  }
}

// Run the load test
runLoadTest().catch(err => {
  console.error('Load test error:', err);
  process.exit(1);
});
