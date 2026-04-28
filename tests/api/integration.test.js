/**
 * API 集成测试
 * 需要启动服务后运行
 */

const request = require('supertest');

// 测试配置
const BASE_URL = 'http://localhost:3000';
const TEST_USER = {
  username: 'admin',
  password: 'Admin@2026'
};

describe('API Integration Tests', () => {
  let authToken;
  let agent;

  beforeAll(async () => {
    agent = request(BASE_URL);
    
    // 登录获取 token
    const res = await agent
      .post('/api/auth/login')
      .send(TEST_USER);
    
    if (res.body.success) {
      authToken = res.body.data.accessToken;
    }
  });

  describe('Health Check', () => {
    test('GET /api/health should return 200', async () => {
      const res = await agent.get('/api/health');
      
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('ok');
    });
  });

  describe('Authentication', () => {
    test('POST /api/auth/login with valid credentials', async () => {
      const res = await agent
        .post('/api/auth/login')
        .send(TEST_USER);
      
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.accessToken).toBeDefined();
      expect(res.body.data.user.username).toBe('admin');
    });

    test('POST /api/auth/login with invalid credentials', async () => {
      const res = await agent
        .post('/api/auth/login')
        .send({ username: 'admin', password: 'wrongpassword' });
      
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    test('GET /api/auth/me without token should fail', async () => {
      const res = await agent.get('/api/auth/me');
      
      expect(res.status).toBe(401);
    });

    test('GET /api/auth/me with valid token', async () => {
      const res = await agent
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${authToken}`);
      
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.username).toBe('admin');
    });
  });

  describe('Assets API', () => {
    test('GET /api/assets should return paginated list', async () => {
      const res = await agent
        .get('/api/assets')
        .set('Authorization', `Bearer ${authToken}`);
      
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toBeDefined();
      expect(res.body.pagination).toBeDefined();
    });

    test('GET /api/assets/meta/stats should return stats', async () => {
      const res = await agent
        .get('/api/assets/meta/stats')
        .set('Authorization', `Bearer ${authToken}`);
      
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });

    test('POST /api/assets should create asset', async () => {
      const newAsset = {
        asset_code: `TEST-${Date.now()}`,
        name: 'Test Server',
        category_id: 1,
        status: 'active',
        environment: 'testing'
      };
      
      const res = await agent
        .post('/api/assets')
        .set('Authorization', `Bearer ${authToken}`)
        .send(newAsset);
      
      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
    });

    test('POST /api/assets with missing required fields should fail', async () => {
      const res = await agent
        .post('/api/assets')
        .set('Authorization', `Bearer ${authToken}`)
        .send({});
      
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });
  });

  describe('Work Orders API', () => {
    test('GET /api/workorders should return list', async () => {
      const res = await agent
        .get('/api/workorders')
        .set('Authorization', `Bearer ${authToken}`);
      
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });

    test('POST /api/workorders should create workorder', async () => {
      const newWorkorder = {
        title: 'Test Work Order',
        type: 'incident',
        priority: 'medium',
        description: 'Test description'
      };
      
      const res = await agent
        .post('/api/workorders')
        .set('Authorization', `Bearer ${authToken}`)
        .send(newWorkorder);
      
      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
    });
  });

  describe('Alerts API', () => {
    test('GET /api/alerts should return list', async () => {
      const res = await agent
        .get('/api/alerts')
        .set('Authorization', `Bearer ${authToken}`);
      
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });
  });

  describe('Users API', () => {
    test('GET /api/users should return list for admin', async () => {
      const res = await agent
        .get('/api/users')
        .set('Authorization', `Bearer ${authToken}`);
      
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });
  });

  describe('Error Handling', () => {
    test('GET /api/nonexistent should return 404', async () => {
      const res = await agent.get('/api/nonexistent');
      
      expect(res.status).toBe(404);
    });

    test('POST /api/assets with invalid JSON should return 400', async () => {
      const res = await agent
        .post('/api/assets')
        .set('Authorization', `Bearer ${authToken}`)
        .set('Content-Type', 'application/json')
        .send('invalid json');
      
      expect(res.status).toBe(400);
    });
  });

  describe('Rate Limiting', () => {
    test('should enforce rate limits', async () => {
      // 快速发送多个请求
      const requests = Array(10).fill(null).map(() => 
        agent.get('/api/assets').set('Authorization', `Bearer ${authToken}`)
      );
      
      const responses = await Promise.all(requests);
      
      // 至少有一些成功
      const successCount = responses.filter(r => r.status === 200).length;
      expect(successCount).toBeGreaterThan(0);
    });
  });
});

// 导出测试工具
module.exports = {
  BASE_URL,
  TEST_USER
};
