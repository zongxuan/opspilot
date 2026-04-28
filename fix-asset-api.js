const fs = require('fs');
let js = fs.readFileSync('js/extracted/asset-api.js', 'utf8');

// Fix null checks for innerHTML operations
js = js.replace(
  /catSelect\.innerHTML \+= /g,
  '(catSelect || {}).innerHTML += '
);
js = js.replace(
  /statSelect\.innerHTML \+= /g,
  '(statSelect || {}).innerHTML += '
);

fs.writeFileSync('js/extracted/asset-api.js', js);
console.log('✅ Fixed asset-api.js null checks');
