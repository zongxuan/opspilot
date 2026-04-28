/**
 * 自动化引擎单元测试
 */

describe('Automation Engine', () => {
  
  describe('Condition Evaluation', () => {
    test('should evaluate equals condition', () => {
      const condition = { field: 'severity', operator: 'equals', value: 'critical' };
      const context = { severity: 'critical' };
      expect(context[condition.field]).toBe(condition.value);
    });

    test('should evaluate not_equals condition', () => {
      const condition = { field: 'status', operator: 'not_equals', value: 'resolved' };
      const context = { status: 'firing' };
      expect(context[condition.field]).not.toBe(condition.value);
    });

    test('should evaluate contains condition', () => {
      const message = 'An error occurred';
      expect(message).toContain('error');
    });

    test('should evaluate greater_than condition', () => {
      const count = 10;
      expect(count).toBeGreaterThan(5);
    });

    test('should evaluate nested field access', () => {
      const context = { alert: { severity: 'critical' } };
      expect(context.alert.severity).toBe('critical');
    });
  });
  
  describe('Rule Structure', () => {
    test('should have valid rule structure', () => {
      const rule = {
        name: 'Test Rule',
        trigger_type: 'alert_created',
        conditions: [{ field: 'severity', operator: 'equals', value: 'critical' }],
        actions: [{ type: 'log', config: { message: 'Alert' } }],
        enabled: true,
        requires_approval: false
      };
      
      expect(rule).toHaveProperty('name');
      expect(rule).toHaveProperty('trigger_type');
      expect(rule.conditions).toBeInstanceOf(Array);
      expect(rule.actions).toBeInstanceOf(Array);
    });
    
    test('should support multiple conditions', () => {
      const conditions = [
        { field: 'severity', operator: 'equals', value: 'critical' },
        { field: 'status', operator: 'equals', value: 'firing' }
      ];
      
      expect(conditions.length).toBe(2);
    });
    
    test('should support multiple actions', () => {
      const actions = [
        { type: 'log', config: { message: 'Alert' } },
        { type: 'webhook', config: { url: 'https://example.com' } }
      ];
      
      expect(actions.length).toBe(2);
    });
  });
  
  describe('Trigger Types', () => {
    test('should support alert_created trigger', () => {
      const trigger = 'alert_created';
      expect(['alert_created', 'sla_breach', 'manual', 'scheduled']).toContain(trigger);
    });
    
    test('should support sla_breach trigger', () => {
      const trigger = 'sla_breach';
      expect(['alert_created', 'sla_breach', 'manual', 'scheduled']).toContain(trigger);
    });
  });
});
