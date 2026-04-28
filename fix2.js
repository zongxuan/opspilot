const fs = require('fs');
let js = fs.readFileSync('server/routes/assets.js', 'utf8');

// Fix double WHERE in expiringResult
js = js.replace(
  `SELECT COUNT(*) as count FROM assets WHERE deleted_at IS NULL
      WHERE warranty_expiry IS NOT NULL`,
  `SELECT COUNT(*) as count FROM assets
      WHERE deleted_at IS NULL AND warranty_expiry IS NOT NULL`
);

// Fix double WHERE in bandwidthResult
js = js.replace(
  `SELECT COALESCE(SUM(bandwidth), 0) as total
      FROM assets WHERE deleted_at IS NULL
      WHERE category_id IN`,
  `SELECT COALESCE(SUM(bandwidth), 0) as total
      FROM assets
      WHERE deleted_at IS NULL AND category_id IN`
);

fs.writeFileSync('server/routes/assets.js', js);
console.log('✅ Fixed double WHERE');
