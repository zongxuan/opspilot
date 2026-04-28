/**
 * Swagger API 文档配置
 * 访问地址: http://localhost:3000/api-docs
 */

const swaggerJsdoc = require('swagger-jsdoc');
const swaggerUi = require('swagger-ui-express');

const options = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'OpsPilot 运维平台 API',
      version: '1.0.0',
      description: '基于控制论优化的企业运维管理平台 API 文档',
      contact: {
        name: 'OpsPilot Team',
        email: 'ops@example.com'
      }
    },
    servers: [
      {
        url: 'http://localhost:3000',
        description: '开发服务器'
      }
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT'
        }
      },
      schemas: {
        Alert: {
          type: 'object',
          properties: {
            id: { type: 'integer' },
            alert_id: { type: 'string' },
            status: { type: 'string', enum: ['firing', 'resolved', 'acknowledged'] },
            severity: { type: 'string', enum: ['critical', 'warning', 'info'] },
            alert_name: { type: 'string' },
            summary: { type: 'string' },
            created_at: { type: 'string', format: 'date-time' }
          }
        },
        Server: {
          type: 'object',
          properties: {
            id: { type: 'integer' },
            name: { type: 'string' },
            ip: { type: 'string' },
            status: { type: 'string' },
            cpu: { type: 'number' },
            mem: { type: 'number' }
          }
        },
        WorkOrder: {
          type: 'object',
          properties: {
            id: { type: 'integer' },
            workorder_code: { type: 'string' },
            title: { type: 'string' },
            status: { type: 'string' },
            priority: { type: 'string' },
            created_at: { type: 'string', format: 'date-time' }
          }
        },
        AutomationRule: {
          type: 'object',
          properties: {
            id: { type: 'integer' },
            name: { type: 'string' },
            description: { type: 'string' },
            trigger_type: { type: 'string' },
            conditions: { type: 'array', items: { type: 'object' } },
            actions: { type: 'array', items: { type: 'object' } },
            enabled: { type: 'boolean' },
            requires_approval: { type: 'boolean' }
          }
        },
        SLAConfig: {
          type: 'object',
          properties: {
            id: { type: 'integer' },
            name: { type: 'string' },
            target: { type: 'number' },
            measurement_window_days: { type: 'integer' },
            created_at: { type: 'string', format: 'date-time' }
          }
        },
        Error: {
          type: 'object',
          properties: {
            success: { type: 'boolean', example: false },
            error: { type: 'string' }
          }
        }
      }
    },
    tags: [
      { name: 'Alerts', description: '告警管理' },
      { name: 'Servers', description: '服务器监控' },
      { name: 'WorkOrders', description: '工单管理' },
      { name: 'Automation', description: '自动化规则引擎' },
      { name: 'SLA', description: 'SLA 管理' },
      { name: 'Trend', description: '趋势分析' },
      { name: 'Assets', description: '资产管理' },
      { name: 'Notifications', description: '通知管理' }
    ]
  },
  apis: [
    './routes/*.js',
    './docs/swagger/*.yaml'
  ]
};

const specs = swaggerJsdoc(options);

module.exports = {
  swaggerUi,
  specs,
  setup: (app) => {
    app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(specs, {
      customCss: '.swagger-ui .topbar { display: none }',
      customSiteTitle: 'OpsPilot API Docs'
    }));
    console.log('📚 API Docs available at /api-docs');
  }
};
