#!/usr/bin/env node
const http = require('http');

const ADMIN_TOKEN = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOjEsInVzZXJuYW1lIjoiYWRtaW4iLCJyb2xlIjoiYWRtaW4iLCJpYXQiOjE3NzU3NTE3MjQsImV4cCI6MTc3NTc1MjYyNH0.jZRUmCNHkJpnB2hUhxj-QFd5F_jaROZBo6qxo64KYLk';

function curl(method, path, token, data) {
  return new Promise((resolve, reject) => {
    const isJson = data && typeof data === 'object';
    const body = isJson ? JSON.stringify(data) : data;
    const options = {
      hostname: 'localhost',
      port: 3000,
      path: path,
      method: method,
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json'
      }
    };
    if (body) options.headers['Content-Length'] = Buffer.byteLength(body);
    const req = http.request(options, (res) => {
      let d = '';
      res.on('data', c => d += c);
      res.on('end', () => resolve({ status: res.statusCode, body: d }));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

async function stressTest() {
  console.log('=== Stress Test 1: 100 webhooks in 10 seconds ===');
  const alerts = [];
  for (let i = 0; i < 100; i++) {
    alerts.push({
      labels: { alertname: `Stress${i}`, severity: 'warning' },
      annotations: { summary: `Stress test ${i}` }
    });
  }

  const start = Date.now();
  let success = 0, fail = 0;
  const promises = alerts.map((a, i) =>
    curl('POST', '/api/alerts/webhook', ADMIN_TOKEN, { alerts: [a] })
      .then(r => { if (r.status === 200) success++; else fail++; })
      .catch(() => fail++)
  );
  await Promise.all(promises);
  const elapsed = Date.now() - start;
  console.log(`100 webhooks: ${success} success, ${fail} failed in ${elapsed}ms`);
  console.log(`Avg per request: ${(elapsed/100).toFixed(2)}ms`);

  console.log('\n=== Stress Test 2: 10 concurrent GET /api/alerts ===');
  const start2 = Date.now();
  const results = await Promise.all(
    Array(10).fill(0).map(() => curl('GET', '/api/alerts?limit=50', ADMIN_TOKEN))
  );
  const elapsed2 = Date.now() - start2;
  const allSuccess = results.every(r => r.status === 200);
  console.log(`10 concurrent GET: ${allSuccess ? 'ALL SUCCESS' : 'SOME FAILED'} in ${elapsed2}ms`);

  console.log('\n=== Stress Test 3: 20 concurrent writes (create channels) ===');
  const channelPromises = Array(20).fill(0).map((_, i) =>
    curl('POST', '/api/notifications/channels', ADMIN_TOKEN, {
      name: `StressChannel${i}`,
      type: 'feishu',
      config: { webhook_url: `https://f.f/${i}`, api_key: 'test' },
      enabled: true
    }).then(r => ({ i, status: r.status, body: r.body }))
  );
  const channelResults = await Promise.all(channelPromises);
  const channelSuccess = channelResults.filter(r => r.status === 200).length;
  console.log(`20 channel creates: ${channelSuccess}/20 succeeded`);

  console.log('\n=== B-SEC-1.4: 100 alerts in single request ===');
  const bulkAlerts = Array(100).fill(0).map((_, i) => ({
    labels: { alertname: `Bulk${i}`, severity: 'warning' },
    annotations: { summary: `Bulk ${i}` }
  }));
  const bulkStart = Date.now();
  const bulkResult = await curl('POST', '/api/alerts/webhook', ADMIN_TOKEN, { alerts: bulkAlerts });
  const bulkElapsed = Date.now() - bulkStart;
  console.log(`100 alerts in one request: status=${bulkResult.status} body=${bulkResult.body.substring(0, 100)} time=${bulkElapsed}ms`);
}

stressTest().catch(console.error);
