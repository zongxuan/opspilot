    // CHART DRAWING
    // ============================================
    function drawLineChart(svgId, data, color, fillColor) {
      const svg = document.getElementById(svgId);
      if (!svg) return;
      const width = svg.viewBox.baseVal.width;
      const height = svg.viewBox.baseVal.height;
      const padding = 2;
      const max = Math.max(...data, 100);
      const points = data.map((v, i) => {
        const x = padding + (i / (data.length - 1)) * (width - padding * 2);
        const y = height - padding - (v / max) * (height - padding * 2);
        return `${x},${y}`;
      }).join(' ');
      
      const areaPoints = `${padding},${height - padding} ${points} ${width - padding},${height - padding}`;
      
      svg.innerHTML = `
        <defs>
          <linearGradient id="grad-${svgId}" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" style="stop-color:${fillColor};stop-opacity:0.4"/>
            <stop offset="100%" style="stop-color:${fillColor};stop-opacity:0"/>
          </linearGradient>
        </defs>
        <polygon points="${areaPoints}" fill="url(#grad-${svgId})"/>
        <polyline points="${points}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
        ${data.map((v, i) => {
          const x = padding + (i / (data.length - 1)) * (width - padding * 2);
          const y = height - padding - (v / max) * (height - padding * 2);
          return `<circle cx="${x}" cy="${y}" r="3" fill="${color}"/>`;
        }).join('')}
      `;
    }
    
    function generateChartData(base, variance, len = 20) {
      const data = [];
      let current = base;
      for (let i = 0; i < len; i++) {
        current = Math.max(10, Math.min(95, current + (Math.random() - 0.5) * variance));
        data.push(Math.round(current));
      }
      return data;
    }
    
