/**
 * 日期格式标准化工具
 * P2-15: 统一日期字段格式
 * 
 * 规则：
 * - 数据库存储: ISO 8601 字符串 (YYYY-MM-DDTHH:mm:ss.sssZ)
 * - API 响应: ISO 8601 字符串
 * - 前端显示: 根据时区格式化
 */

/**
 * 日期格式常量
 */
const DATE_FORMATS = {
  ISO: 'YYYY-MM-DDTHH:mm:ss.sssZ',
  DATE: 'YYYY-MM-DD',
  TIME: 'HH:mm:ss',
  DATETIME: 'YYYY-MM-DD HH:mm:ss',
  DISPLAY: 'YYYY年MM月DD日 HH:mm',
  DISPLAY_DATE: 'YYYY年MM月DD日',
  RELATIVE: 'relative'  // "3天前", "刚刚" 等
};

/**
 * 日期工具类
 */
class DateUtils {
  /**
   * 标准化为 ISO 8601 格式
   */
  static toISO(date) {
    if (!date) return null;
    
    const d = date instanceof Date ? date : new Date(date);
    
    if (isNaN(d.getTime())) {
      console.warn('[DateUtils] Invalid date:', date);
      return null;
    }
    
    return d.toISOString();
  }

  /**
   * 解析各种日期格式
   */
  static parse(date) {
    if (!date) return null;
    
    if (date instanceof Date) return date;
    
    // 尝试多种格式
    const formats = [
      // ISO 8601
      /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/,
      // 日期时间
      /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})/,
      // 日期
      /^(\d{4})-(\d{2})-(\d{2})$/,
      // 时间戳（毫秒）
      /^\d{13}$/,
      // 时间戳（秒）
      /^\d{10}$/
    ];

    for (const format of formats) {
      if (format.test(date)) {
        const d = new Date(date);
        if (!isNaN(d.getTime())) {
          return d;
        }
      }
    }

    // 最后尝试直接解析
    const d = new Date(date);
    return isNaN(d.getTime()) ? null : d;
  }

  /**
   * 格式化日期
   */
  static format(date, format = DATE_FORMATS.DATETIME) {
    const d = this.parse(date);
    if (!d) return '';

    const pad = (n) => String(n).padStart(2, '0');
    
    const parts = {
      YYYY: d.getFullYear(),
      MM: pad(d.getMonth() + 1),
      DD: pad(d.getDate()),
      HH: pad(d.getHours()),
      mm: pad(d.getMinutes()),
      ss: pad(d.getSeconds()),
      sss: String(d.getMilliseconds()).padStart(3, '0')
    };

    let result = format;
    for (const [key, value] of Object.entries(parts)) {
      result = result.replace(key, value);
    }
    
    return result;
  }

  /**
   * 相对时间（"刚刚", "3分钟前"）
   */
  static relative(date, locale = 'zh-CN') {
    const d = this.parse(date);
    if (!d) return '';

    const now = new Date();
    const diff = now.getTime() - d.getTime();
    const seconds = Math.floor(diff / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);
    const months = Math.floor(days / 30);
    const years = Math.floor(days / 365);

    const zhMessages = {
      just: '刚刚',
      minutesAgo: (n) => `${n}分钟前`,
      hoursAgo: (n) => `${n}小时前`,
      daysAgo: (n) => `${n}天前`,
      monthsAgo: (n) => `${n}个月前`,
      yearsAgo: (n) => `${n}年前`
    };

    const enMessages = {
      just: 'just now',
      minutesAgo: (n) => `${n} minute${n > 1 ? 's' : ''} ago`,
      hoursAgo: (n) => `${n} hour${n > 1 ? 's' : ''} ago`,
      daysAgo: (n) => `${n} day${n > 1 ? 's' : ''} ago`,
      monthsAgo: (n) => `${n} month${n > 1 ? 's' : ''} ago`,
      yearsAgo: (n) => `${n} year${n > 1 ? 's' : ''} ago`
    };

    const messages = locale === 'zh-CN' ? zhMessages : enMessages;

    if (seconds < 60) return messages.just;
    if (minutes < 60) return messages.minutesAgo(minutes);
    if (hours < 24) return messages.hoursAgo(hours);
    if (days < 30) return messages.daysAgo(days);
    if (months < 12) return messages.monthsAgo(months);
    return messages.yearsAgo(years);
  }

  /**
   * 检查是否为有效日期
   */
  static isValid(date) {
    const d = this.parse(date);
    return d !== null && !isNaN(d.getTime());
  }

  /**
   * 获取当前时间戳（毫秒）
   */
  static now() {
    return Date.now();
  }

  /**
   * 获取当前 ISO 字符串
   */
  static nowISO() {
    return new Date().toISOString();
  }

  /**
   * 添加天数
   */
  static addDays(date, days) {
    const d = this.parse(date);
    if (!d) return null;
    d.setDate(d.getDate() + days);
    return d;
  }

  /**
   * 添加小时
   */
  static addHours(date, hours) {
    const d = this.parse(date);
    if (!d) return null;
    d.setHours(d.getHours() + hours);
    return d;
  }

  /**
   * 计算两个日期之间的天数差
   */
  static diffDays(date1, date2) {
    const d1 = this.parse(date1);
    const d2 = this.parse(date2);
    if (!d1 || !d2) return null;
    
    const diff = Math.abs(d1.getTime() - d2.getTime());
    return Math.floor(diff / (1000 * 60 * 60 * 24));
  }

  /**
   * 检查日期是否在范围内
   */
  static isInRange(date, start, end) {
    const d = this.parse(date);
    const s = this.parse(start);
    const e = this.parse(end);
    
    if (!d || !s || !e) return false;
    
    return d >= s && d <= e;
  }
}

/**
 * 数据库日期标准化中间件
 */
function dateNormalizationMiddleware(req, res, next) {
  const originalJson = res.json.bind(res);
  
  res.json = function(data) {
    if (data && typeof data === 'object') {
      data = normalizeDates(data);
    }
    return originalJson(data);
  };
  
  next();
}

/**
 * 递归标准化对象中的日期字段
 */
function normalizeDates(obj, depth = 0) {
  if (depth > 10) return obj;
  
  if (Array.isArray(obj)) {
    return obj.map(item => normalizeDates(item, depth + 1));
  }
  
  if (obj && typeof obj === 'object' && !(obj instanceof Date)) {
    const normalized = {};
    
    for (const [key, value] of Object.entries(obj)) {
      // 检查是否为日期字段
      if (isDateField(key) && value) {
        if (value instanceof Date) {
          normalized[key] = value.toISOString();
        } else if (typeof value === 'string' || typeof value === 'number') {
          const d = DateUtils.parse(value);
          normalized[key] = d ? d.toISOString() : value;
        } else {
          normalized[key] = value;
        }
      } else if (typeof value === 'object') {
        normalized[key] = normalizeDates(value, depth + 1);
      } else {
        normalized[key] = value;
      }
    }
    
    return normalized;
  }
  
  return obj;
}

/**
 * 检查字段名是否为日期字段
 */
function isDateField(fieldName) {
  const dateFieldPatterns = [
    /_at$/i,           // created_at, updated_at, fired_at
    /_date$/i,         // birth_date, start_date
    /date$/i,          // date, createdDate
    /time$/i,          // time, loginTime
    /^timestamp$/i,    // timestamp
    /datetime$/i       // datetime
  ];
  
  return dateFieldPatterns.some(pattern => pattern.test(fieldName));
}

/**
 * SQL 日期函数辅助
 */
const SQL_DATE_FUNCTIONS = {
  // 当前时间
  NOW: "datetime('now')",
  
  // 当前时间戳
  CURRENT_TIMESTAMP: "strftime('%s', 'now')",
  
  // 格式化日期
  FORMAT: (format = '%Y-%m-%d %H:%M:%S') => `strftime('${format}', created_at)`,
  
  // 日期比较
  COMPARE: (field, operator, value) => `${field} ${operator} '${value}'`,
  
  // 日期范围
  RANGE: (field, start, end) => `${field} BETWEEN '${start}' AND '${end}'`,
  
  // 日期分组（按天/周/月）
  GROUP_BY_DAY: (field) => `date(${field})`,
  GROUP_BY_MONTH: (field) => `strftime('%Y-%m', ${field})`,
  GROUP_BY_YEAR: (field) => `strftime('%Y', ${field})`
};

/**
 * 检查数据库日期字段一致性
 */
function checkDateFields(db) {
  const tablesResult = db.exec(`
    SELECT name FROM sqlite_master 
    WHERE type='table' AND name NOT LIKE 'sqlite_%'
  `);

  const issues = [];

  tablesResult[0]?.values.forEach(row => {
    const tableName = row[0];
    const columnsResult = db.exec(`PRAGMA table_info(${tableName})`);
    
    if (columnsResult[0]) {
      columnsResult[0].values.forEach(col => {
        const [cid, name, type, notnull, defaultVal, pk] = col;
        
        // 检查日期字段
        if (isDateField(name)) {
          // 检查类型
          const upperType = (type || '').toUpperCase();
          if (!['TEXT', 'DATETIME', 'TIMESTAMP', 'DATE'].includes(upperType)) {
            issues.push({
              table: tableName,
              column: name,
              type: type,
              issue: 'DATE_FIELD_WRONG_TYPE',
              suggestion: 'TEXT'
            });
          }
          
          // 检查默认值
          if (name === 'created_at' && !defaultVal) {
            issues.push({
              table: tableName,
              column: name,
              issue: 'MISSING_DEFAULT',
              suggestion: "DEFAULT CURRENT_TIMESTAMP"
            });
          }
        }
      });
    }
  });

  return issues;
}

/**
 * 前端日期格式化函数
 */
function formatDateForDisplay(date, format = 'DISPLAY') {
  if (!date) return '';
  
  const d = DateUtils.parse(date);
  if (!d) return date;
  
  switch (format) {
    case 'RELATIVE':
      return DateUtils.relative(d);
    case 'DATE':
      return DateUtils.format(d, DATE_FORMATS.DATE);
    case 'DATETIME':
      return DateUtils.format(d, DATE_FORMATS.DATETIME);
    case 'DISPLAY':
      return DateUtils.format(d, DATE_FORMATS.DISPLAY);
    case 'ISO':
    default:
      return DateUtils.toISO(d);
  }
}

module.exports = {
  DATE_FORMATS,
  DateUtils,
  dateNormalizationMiddleware,
  normalizeDates,
  isDateField,
  SQL_DATE_FUNCTIONS,
  checkDateFields,
  formatDateForDisplay
};
