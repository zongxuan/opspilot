/**
 * 认证 API 单元测试
 */

// Mock 数据库
const mockDb = {
  exec: jest.fn(),
  run: jest.fn()
};

// 设置全局 db
global.db = mockDb;

// 测试配置
const testUser = {
  id: 1,
  username: 'testuser',
  password: 'Test@123456',
  email: 'test@example.com',
  role: 'admin'
};

describe('Auth Module', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('Password Hashing', () => {
    test('should hash password correctly', async () => {
      const bcrypt = require('bcryptjs');
      const hash = await bcrypt.hash('Test@123456', 10);
      
      expect(hash).toBeDefined();
      expect(hash.length).toBeGreaterThan(20);
      expect(hash).not.toBe('Test@123456');
    });

    test('should verify correct password', async () => {
      const bcrypt = require('bcryptjs');
      const hash = await bcrypt.hash('Test@123456', 10);
      const isValid = await bcrypt.compare('Test@123456', hash);
      
      expect(isValid).toBe(true);
    });

    test('should reject wrong password', async () => {
      const bcrypt = require('bcryptjs');
      const hash = await bcrypt.hash('Test@123456', 10);
      const isValid = await bcrypt.compare('WrongPassword', hash);
      
      expect(isValid).toBe(false);
    });
  });

  describe('JWT Token', () => {
    test('should generate valid token', () => {
      const jwt = require('jsonwebtoken');
      const secret = 'test-secret-key';
      
      const token = jwt.sign(
        { id: 1, username: 'testuser', role: 'admin' },
        secret,
        { expiresIn: '2h' }
      );
      
      expect(token).toBeDefined();
      expect(typeof token).toBe('string');
      
      const decoded = jwt.verify(token, secret);
      expect(decoded.id).toBe(1);
      expect(decoded.username).toBe('testuser');
    });

    test('should reject invalid token', () => {
      const jwt = require('jsonwebtoken');
      const secret = 'test-secret-key';
      
      expect(() => {
        jwt.verify('invalid-token', secret);
      }).toThrow();
    });

    test('should reject expired token', () => {
      const jwt = require('jsonwebtoken');
      const secret = 'test-secret-key';
      
      const token = jwt.sign(
        { id: 1 },
        secret,
        { expiresIn: '-1h' }  // 已过期
      );
      
      expect(() => {
        jwt.verify(token, secret);
      }).toThrow('jwt expired');
    });
  });

  describe('Input Validation', () => {
    test('should validate email format', () => {
      const { REGEX } = require('../js/utils/constants');
      
      expect(REGEX.email.test('test@example.com')).toBe(true);
      expect(REGEX.email.test('invalid-email')).toBe(false);
      expect(REGEX.email.test('test@')).toBe(false);
    });

    test('should validate username format', () => {
      const { REGEX } = require('../js/utils/constants');
      
      expect(REGEX.username.test('admin')).toBe(true);
      expect(REGEX.username.test('user123')).toBe(true);
      expect(REGEX.username.test('1user')).toBe(false);  // 必须字母开头
      expect(REGEX.username.test('ab')).toBe(false);     // 太短
    });

    test('should validate password strength', () => {
      const { REGEX } = require('../js/utils/constants');
      
      expect(REGEX.password.test('Test@123456')).toBe(true);
      expect(REGEX.password.test('weak')).toBe(false);
      expect(REGEX.password.test('NoSpecialChar123')).toBe(false);
    });
  });
});

describe('Error Handling', () => {
  test('should create BusinessError correctly', () => {
    const { BusinessError, ErrorCodes } = require('../server/lib/errors');
    
    const error = new BusinessError('A20001');
    
    expect(error.code).toBe('A20001');
    expect(error.message).toBe('用户名或密码错误');
    expect(error.httpCode).toBe(401);
  });

  test('should serialize error to JSON', () => {
    const { BusinessError, ErrorCodes } = require('../server/lib/errors');
    
    const error = new BusinessError('G30001', 'Asset not found');
    const json = error.toJSON();
    
    expect(json.success).toBe(false);
    expect(json.error.code).toBe('G30001');
    expect(json.error.detail).toBe('Asset not found');
  });
});

describe('Validation Library', () => {
  test('should validate required fields', () => {
    const { validate } = require('../server/lib/validation');
    
    const schema = {
      username: { required: true, type: 'string' },
      email: { required: true, type: 'email' }
    };
    
    const result = validate({ username: 'test', email: 'test@example.com' }, schema);
    expect(result.valid).toBe(true);
    
    const invalid = validate({ username: '' }, schema);
    expect(invalid.valid).toBe(false);
  });

  test('should validate string length', () => {
    const { validate } = require('../server/lib/validation');
    
    const schema = {
      name: { type: 'string', minLength: 2, maxLength: 50 }
    };
    
    expect(validate({ name: 'ab' }, schema).valid).toBe(true);
    expect(validate({ name: 'a' }, schema).valid).toBe(false);
    expect(validate({ name: 'a'.repeat(51) }, schema).valid).toBe(false);
  });

  test('should validate numeric range', () => {
    const { validate } = require('../server/lib/validation');
    
    const schema = {
      age: { type: 'number', min: 0, max: 150 }
    };
    
    expect(validate({ age: 25 }, schema).valid).toBe(true);
    expect(validate({ age: -1 }, schema).valid).toBe(false);
    expect(validate({ age: 200 }, schema).valid).toBe(false);
  });
});
