    // ============================================
    // INIT & LIVE UPDATE
    // ============================================
    function updateTime() {
      const now = new Date();
      document.getElementById('lastUpdateTime').textContent = 
        now.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    }
    
    function init() {
      renderServerTable();
      renderAlertList();
      renderJobList();
      renderLogList();
      renderAlertTable();
      drawTopology();
      loadMeta();
      
      // Initial charts
      drawLineChart('mainChart', generateChartData(50, 25, 30), '#3b82f6', '#3b82f6');
      drawLineChart('qpsChart', generateChartData(60, 20), '#3b82f6', '#3b82f6');
      drawLineChart('latencyChart', generateChartData(45, 15), '#f59e0b', '#f59e0b');
      drawLineChart('errorChart', generateChartData(12, 8), '#ef4444', '#ef4444');
      
      updateTime();
      setInterval(updateTime, 1000);
      
      // Live chart update
      setInterval(() => {
        const cpuData = generateChartData(50, 25, 30);
        const memData = generateChartData(40, 20, 30);
        const netData = generateChartData(30, 25, 30);
        
        // For dashboard we just regenerate
        if (document.getElementById('page-dashboard').classList.contains('active')) {
          drawLineChart('mainChart', cpuData, '#3b82f6', '#3b82f6');
        }
      }, 5000);
    }
    
    init();
