    // ============================================
    // NAVIGATION
    // ============================================

    // ============ Auth Guard + Init ============
    function init() {
      // 页面加载时检查登录状态
      if (!AUTH.isLoggedIn()) {
        window.location.href = '/login.html';
        return;
      }

      // 更新导航栏用户名显示
      const user = AUTH.getUser();
      if (user) {
        const avatar = document.getElementById('navbarAvatar');
        const username = document.getElementById('navbarUsername');
        if (avatar) avatar.textContent = (user.username || user.name || 'U').charAt(0).toUpperCase();
        if (username) username.textContent = user.username || user.name || '用户';
      }

      // 绑定登出按钮
      const logoutBtn = document.getElementById('navbarLogout');
      if (logoutBtn) {
        logoutBtn.addEventListener('click', () => AUTH.logout());
      }

      // 菜单权限控制
      applyMenuPermissions(user);
    }

    // 根据用户角色隐藏无权限菜单
    function applyMenuPermissions(user) {
      if (!user) return;
      document.querySelectorAll('[data-role-required]').forEach(el => {
        const required = el.dataset.roleRequired;
        const allowed = required.split(',').map(r => r.trim());
        if (!allowed.includes(user.role)) {
          el.style.display = 'none';
        }
      });
      // viewer 角色额外隐藏写操作入口
      if (user.role === 'viewer') {
        document.querySelectorAll('[data-role-writer]').forEach(el => {
          el.style.display = 'none';
        });
      }
    }

    function navigateTo(page) {
      document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
      document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
      
      const targetPage = document.getElementById(`page-${page}`);
      const targetNav = document.querySelector(`[data-page="${page}"]`);
      if (targetPage) targetPage.classList.add('active');
      if (targetNav) targetNav.classList.add('active');
      
      // Re-render charts when page becomes visible
      if (page === 'dashboard') {
        renderAlertList();
      } else if (page === 'server') {
        renderServerTable();
      } else if (page === 'app') {
        drawTopology();
        drawLineChart('qpsChart', generateChartData(60, 20), '#3b82f6', '#3b82f6');
        drawLineChart('latencyChart', generateChartData(45, 15), '#f59e0b', '#f59e0b');
        drawLineChart('errorChart', generateChartData(12, 8), '#ef4444', '#ef4444');
      } else if (page === 'alert') {
        renderAlertTable();
      } else if (page === 'job') {
        renderJobList();
      } else if (page === 'log') {
        renderLogList();
      } else if (page === 'asset') {
        loadAssets(1);
        loadStats();
      }
    }
    
    // Sidebar nav click
    document.querySelectorAll('.nav-item').forEach(item => {
      item.addEventListener('click', () => navigateTo(item.dataset.page));
    });
    
    // Asset tabs
    document.querySelectorAll('.asset-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.asset-tab').forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
      });
    });
    
    // Tree items
    document.querySelectorAll('.tree-item').forEach(item => {
      item.addEventListener('click', () => {
        document.querySelectorAll('.tree-item').forEach(i => i.classList.remove('active'));
        item.classList.add('active');
      });
    });

    // 页面加载时执行初始化
    init();
