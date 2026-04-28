// ============================================
// TOPOLOGY VISUALIZER - Microservice Topology SVG Renderer
// ============================================
// Dependencies: None (pure SVG rendering)

function drawTopology() {
  const svg = document.getElementById('topologySvg');
  if (!svg) return;
  
  const services = [
    { id: 'gateway', name: 'API网关', x: 400, y: 40, color: '#3b82f6' },
    { id: 'user', name: '用户服务', x: 180, y: 120, color: '#22c55e' },
    { id: 'order', name: '订单服务', x: 400, y: 120, color: '#22c55e' },
    { id: 'pay', name: '支付服务', x: 620, y: 120, color: '#22c55e' },
    { id: 'db', name: 'MySQL', x: 180, y: 220, color: '#a855f7' },
    { id: 'cache', name: 'Redis', x: 400, y: 220, color: '#a855f7' },
    { id: 'mq', name: 'Kafka', x: 620, y: 220, color: '#a855f7' },
  ];
  
  const connections = [
    ['gateway', 'user'], ['gateway', 'order'], ['gateway', 'pay'],
    ['user', 'db'], ['order', 'db'], ['order', 'cache'],
    ['pay', 'mq'], ['order', 'mq']
  ];
  
  const getNode = id => services.find(s => s.id === id);
  
  svg.innerHTML = `
    <defs>
      <marker id="arrowhead" markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto">
        <polygon points="0 0, 10 3.5, 0 7" fill="rgba(255,255,255,0.2)"/>
      </marker>
    </defs>
    ${connections.map(([from, to]) => {
      const f = getNode(from), t = getNode(to);
      return `<line x1="${f.x}" y1="${f.y}" x2="${t.x}" y2="${t.y}" stroke="rgba(255,255,255,0.15)" stroke-width="2" marker-end="url(#arrowhead)"/>`;
    }).join('')}
    ${services.map(s => `
      <g transform="translate(${s.x},${s.y})">
        <circle r="32" fill="${s.color}" opacity="0.15"/>
        <circle r="28" fill="${s.color}" opacity="0.3"/>
        <circle r="24" fill="${s.color}"/>
        <text y="5" text-anchor="middle" fill="white" font-size="11" font-weight="600">${s.name}</text>
      </g>
    `).join('')}
  `;
}
