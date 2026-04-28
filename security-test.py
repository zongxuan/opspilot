#!/usr/bin/env python3
import subprocess
import json
import sys

ADMIN_TOKEN = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOjEsInVzZXJuYW1lIjoiYWRtaW4iLCJyb2xlIjoiYWRtaW4iLCJpYXQiOjE3NzU3NTE3MjQsImV4cCI6MTc3NTc1MjYyNH0.jZRUmCNHkJpnB2hUhxj-QFd5F_jaROZBo6qxo64KYLk"
VIEWER_TOKEN = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOjIsInVzZXJuYW1lIjoidmlld2VyIiwicm9sZSI6InZpZXdlciIsImlhdCI6MTc3NTc1MTc0NSwiZXhwIjoxNzc1NzUyNjQ1fQ.q_gQKb-dWZ9C6tywT35ESv22kosQ1s4aSM6sZcJJHyY"

def curl(method, url, token=None, data=None, content_type="application/json", extra_headers=None):
    cmd = ["curl", "-s", "-X", method, url]
    if token:
        cmd += ["-H", f"Authorization: Bearer {token}"]
    if content_type:
        cmd += ["-H", f"Content-Type: {content_type}"]
    if data:
        cmd += ["-d", data]
    result = subprocess.run(cmd, capture_output=True, text=True)
    return result.stdout

print("=== B-SEC-1.6: 超大字段 (>10KB summary) ===")
large_str = "x" * 15000
payload = {
    "alerts": [{
        "labels": {"alertname": "BigAlert", "severity": "warning"},
        "annotations": {"summary": large_str, "description": large_str[:5000]}
    }]
}
resp = curl("POST", "http://localhost:3000/api/alerts/webhook", ADMIN_TOKEN, json.dumps(payload))
print(resp[:300])

print("\n=== B-SEC-1.7: SQL注入 in labels ===")
sql_payload = {
    "alerts": [{
        "labels": {"alertname": "SQLTest", "severity": "warning", "host": "' OR 1=1 --"},
        "annotations": {"summary": "SQL injection test"}
    }]
}
resp = curl("POST", "http://localhost:3000/api/alerts/webhook", ADMIN_TOKEN, json.dumps(sql_payload))
print(resp)
# Now query it back
resp = curl("GET", "http://localhost:3000/api/alerts?search=OR", ADMIN_TOKEN)
data = json.loads(resp)
print(f"Search results for 'OR': {data.get('total', 'N/A')} alerts")

print("\n=== B-SEC-3.3: 空查询不存在字段 ===")
resp = curl("GET", "http://localhost:3000/api/alerts?nonexistent_field=abc", ADMIN_TOKEN)
print(resp[:200])

print("\n=== C-SEC-2.1: 模板变量注入 ===")
# Create template with injection attempt
template_payload = {
    "name": "InjectionTemplate",
    "channel_type": "feishu",
    "subject": "Alert: {{alertName}}",
    "content": "{{alertName}}; DROP TABLE users; --",
    "variables": ["alertName"]
}
resp = curl("POST", "http://localhost:3000/api/notifications/templates", ADMIN_TOKEN, json.dumps(template_payload))
print(resp)

print("\n=== C-SEC-2.2: 模板名称XSS ===")
xss_template = {
    "name": "<img src=x onerror=alert(1)>",
    "channel_type": "feishu",
    "subject": "Test",
    "content": "Test content"
}
resp = curl("POST", "http://localhost:3000/api/notifications/templates", ADMIN_TOKEN, json.dumps(xss_template))
print(resp)
# List templates to check stored value
resp = curl("GET", "http://localhost:3000/api/notifications/templates", ADMIN_TOKEN)
templates = json.loads(resp)
for t in templates.get('data', []):
    if 'onerror' in str(t.get('name', '')):
        print(f"XSS stored unescaped in template: {t}")

print("\n=== C-SEC-1.1: AES加密验证 ===")
# Create a notification channel
channel_payload = {
    "name": "TestFeishu",
    "type": "feishu",
    "config": {"webhook_url": "https://open.feishu.cn/webhook/test123", "api_key": "secret-api-key-12345"},
    "enabled": True
}
resp = curl("POST", "http://localhost:3000/api/notifications/channels", ADMIN_TOKEN, json.dumps(channel_payload))
print(f"Create channel response: {resp}")

# Check the database - look at raw config field
# We can't directly query DB, but we can see if decrypt works
resp = curl("GET", "http://localhost:3000/api/notifications/channels/1", ADMIN_TOKEN)
print(f"Get channel (with decrypted config): {resp[:300]}")

print("\n=== C-SEC-3.2: Email目标地址注入 ===")
# This test checks if email addresses with newlines are handled
email_payload = {
    "channel_id": 1,
    "event_type": "alert_firing",
    "template_id": 1,
    "target": "legit@example.com\nBcc: evil@evil.com",
    "payload": {"alertName": "Test", "severity": "warning"}
}
resp = curl("POST", "http://localhost:3000/api/notifications/send", ADMIN_TOKEN, json.dumps(email_payload))
print(resp[:200])

print("\n=== C-SEC-3.3: 飞书Webhook URL白名单 ===")
# Try to set a non-feishu webhook URL
fake_channel = {
    "name": "FakeWebhook",
    "type": "feishu",
    "config": {"webhook_url": "https://attacker.com/malicious/webhook", "api_key": "test"},
    "enabled": True
}
resp = curl("POST", "http://localhost:3000/api/notifications/channels", ADMIN_TOKEN, json.dumps(fake_channel))
print(f"Create fake channel: {resp}")

print("\n=== Replay attack test (same payload within 30s) ===")
replay_payload = {
    "alerts": [{
        "labels": {"alertname": "ReplayTest", "severity": "info"},
        "annotations": {"summary": "replay test"}
    }]
}
resp1 = curl("POST", "http://localhost:3000/api/alerts/webhook", ADMIN_TOKEN, json.dumps(replay_payload))
print(f"First request: {resp1}")
resp2 = curl("POST", "http://localhost:3000/api/alerts/webhook", ADMIN_TOKEN, json.dumps(replay_payload))
print(f"Second request (should dedup): {resp2}")

print("\n=== Bulk alert test (100 alerts) ===")
bulk = {"alerts": []}
for i in range(100):
    bulk["alerts"].append({
        "labels": {"alertname": f"BulkAlert{i}", "severity": "warning"},
        "annotations": {"summary": f"Bulk test {i}"}
    })
resp = curl("POST", "http://localhost:3000/api/alerts/webhook", ADMIN_TOKEN, json.dumps(bulk))
print(f"Bulk response: {resp[:200]}")

print("\n=== Stress test: 10 concurrent GET /api/alerts ===")
import concurrent.futures, time
start = time.time()
def get_alerts():
    return curl("GET", "http://localhost:3000/api/alerts?limit=50", ADMIN_TOKEN)
with concurrent.futures.ThreadPoolExecutor(max_workers=10) as executor:
    futures = [executor.submit(get_alerts) for _ in range(10)]
    results = [f.result() for f in concurrent.futures.as_completed(futures)]
elapsed = time.time() - start
print(f"10 concurrent requests completed in {elapsed:.2f}s")
success_count = sum(1 for r in results if '"success":true' in r)
print(f"Success count: {success_count}/10")
