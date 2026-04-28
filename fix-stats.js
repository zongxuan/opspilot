const fs = require('fs');
let js = fs.readFileSync('server/routes/assets.js', 'utf8');

// Fix the corrupted SQL in stats section
const oldSection = `const onlineResult = queryOne("SELECT COUNT(*) as count FROM assets WHERE status_id = 1 OR status_id = 7");
    const online = onlineResult ? onlineResult.count : 0;

    // Calculate expiring warranty (within 90 days)
    const thirtyDaysLater = new Date();
    thirtyDaysLater.setDate(thirtyDaysLater.getDate() + 90);
    const expiringResult = queryAll(\`
      SELECT COUNT(*) as count FROM assets WHERE deleted_at IS NULL
      WHERE warranty_expiry IS NOT NULL
      AND deleted_at IS NULL AND warranty_expiry != ''
      AND date(warranty_expiry) <= date('now', '+90 days')
      AND date(warranty_expiry) >= date('now')
    \`);
    const expiringWarranty = expiringResult ? expiringResult[0].count : 0;

    // Calculate total cloud bandwidth (for cloud servers with bandwidth > 0)
    // Cloud server categories: 2=云服务器, 5=负载均衡, 6=CDN, 7=DNS, 9=对象存储
    const bandwidthResult = queryOne(\`
      SELECT COALESCE(SUM(bandwidth), 0) as total
      FROM assets WHERE deleted_at IS NULL
      WHERE category_id IN (2, 5, 6, 7, 9)
      AND bandwidth > 0
    \`);
    const cloudBandwidth = bandwidthResult ? bandwidthResult.total : 0;`;

const newSection = `const onlineResult = queryOne("SELECT COUNT(*) as count FROM assets WHERE deleted_at IS NULL AND (status_id = 1 OR status_id = 7)");
    const online = onlineResult ? onlineResult.count : 0;

    // Calculate expiring warranty (within 90 days)
    const thirtyDaysLater = new Date();
    thirtyDaysLater.setDate(thirtyDaysLater.getDate() + 90);
    const expiringResult = queryAll(\`
      SELECT COUNT(*) as count FROM assets
      WHERE deleted_at IS NULL
      AND warranty_expiry IS NOT NULL
      AND warranty_expiry != ''
      AND date(warranty_expiry) <= date('now', '+90 days')
      AND date(warranty_expiry) >= date('now')
    \`);
    const expiringWarranty = expiringResult ? expiringResult[0].count : 0;

    // Calculate total cloud bandwidth (for cloud servers with bandwidth > 0)
    // Cloud server categories: 2=云服务器, 5=负载均衡, 6=CDN, 7=DNS, 9=对象存储
    const bandwidthResult = queryOne(\`
      SELECT COALESCE(SUM(bandwidth), 0) as total
      FROM assets
      WHERE deleted_at IS NULL
      AND category_id IN (2, 5, 6, 7, 9)
      AND bandwidth > 0
    \`);
    const cloudBandwidth = bandwidthResult ? bandwidthResult.total : 0;`;

js = js.replace(oldSection, newSection);

// Also fix other stats queries to include deleted_at IS NULL
js = js.replace(
  /SELECT COUNT\(\*\) as count FROM assets$/gm,
  "SELECT COUNT(*) as count FROM assets WHERE deleted_at IS NULL"
);

fs.writeFileSync('server/routes/assets.js', js);
console.log('✅ Fixed stats queries');
