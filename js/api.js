    // ============================================
    // ASSET API
    // ============================================
    const API_BASE = '/api';
    let assetCurrentPage = 1;
    let assetTotalPages = 1;
    let assetCategories = [];
    let assetStatuses = [];
    
    async function loadMeta() {
      try {
        const [catRes, statRes] = await Promise.all([
          fetch(`${API_BASE}/assets/meta/categories`),
          fetch(`${API_BASE}/assets/meta/statuses`)
        ]);
        const catData = await catRes.json();
        const statData = await statRes.json();
        assetCategories = catData.data || [];
        assetStatuses = statData.data || [];
        
        // Populate filter dropdowns
        const catSelect = document.getElementById('filterCategory');
        const formCatSelect = document.getElementById('formCategory');
        assetCategories.forEach(c => {
          catSelect.innerHTML += `<option value="${c.id}">${XSS.escape(c.name || '')}</option>`;
          formCatSelect.innerHTML += `<option value="${c.id}">${XSS.escape(c.name || '')}</option>`;
        });
        
        const statSelect = document.getElementById('filterStatus');
        const formStatSelect = document.getElementById('formStatus');
        assetStatuses.forEach(s => {
          statSelect.innerHTML += `<option value="${s.id}">${XSS.escape(s.name || '')}</option>`;
          formStatSelect.innerHTML += `<option value="${s.id}">${XSS.escape(s.name || '')}</option>`;
        });
      } catch (err) {
        console.error('Failed to load meta:', err);
      }
    }
    
    async function loadStats() {
      try {
        const res = await fetch(`${API_BASE}/assets/meta/stats`);
        const data = await res.json();
        if (data.success) {
          const s = data.data;
          document.getElementById('statTotal').textContent = s.total;
          document.getElementById('statValue').textContent = s.totalValue > 0 ? `¥${(s.totalValue/10000).toFixed(1)}万` : '-';
          const online = s.byStatus.find(x => x.name === '在线');
          document.getElementById('statOnline').textContent = online ? online.count : 0;
          document.getElementById('statExpiring').textContent = s.expiringWarranty;
          document.getElementById('statWithIp').textContent = s.withIp + '/' + s.total;
        }
      } catch (err) {
        console.error('Failed to load stats:', err);
      }
    }
    
