/**
 * Trello 集成配置前端
 */

// Trello 配置模态框
let trelloModal = null;

/**
 * 打开 Trello 配置模态框
 */
function openTrelloConfig() {
  if (!trelloModal) {
    createTrelloModal();
  }
  trelloModal.style.display = 'flex';
  loadTrelloStatus();
  loadTrelloConfig();
}

/**
 * 关闭 Trello 配置模态框
 */
function closeTrelloConfig() {
  if (trelloModal) {
    trelloModal.style.display = 'none';
  }
}

/**
 * 创建 Trello 配置模态框
 */
function createTrelloModal() {
  trelloModal = document.createElement('div');
  trelloModal.id = 'trelloConfigModal';
  trelloModal.style.cssText = 'display:none;position:fixed;top:0;left:0;right:0;bottom:0;z-index:300;background:rgba(0,0,0,0.6);backdrop-filter:blur(4px);align-items:center;justify-content:center';
  trelloModal.innerHTML = `
    <div style="background:var(--bg-secondary);border:1px solid var(--border-color);border-radius:16px;width:800px;max-height:85vh;overflow:hidden;display:flex;flex-direction:column">
      <div style="padding:20px 24px;border-bottom:1px solid var(--border-color);display:flex;align-items:center;justify-content:space-between">
        <h3 style="font-size:16px;font-weight:600">🤝 Trello 集成配置</h3>
        <button onclick="closeTrelloConfig()" style="width:32px;height:32px;border-radius:50%;display:flex;align-items:center;justify-content:center;color:var(--text-secondary);background:none;border:none;cursor:pointer">
          <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <line x1="18" x2="6" y1="6" y2="18"/><line x1="6" x2="18" y1="6" y2="18"/>
          </svg>
        </button>
      </div>
      <div style="padding:24px;overflow-y:auto;flex:1">
        <!-- 连接状态 -->
        <div style="margin-bottom:24px">
          <div style="font-size:12px;font-weight:600;color:var(--text-secondary);margin-bottom:12px;padding-bottom:8px;border-bottom:1px solid var(--border-color)">连接状态</div>
          <div id="trello-status" style="display:flex;align-items:center;gap:12px;padding:12px;background:var(--bg-primary);border-radius:8px">
            <span style="font-size:13px;color:var(--text-secondary)">检查中...</span>
          </div>
        </div>
        
        <!-- 看板配置 -->
        <div style="margin-bottom:24px">
          <div style="font-size:12px;font-weight:600;color:var(--text-secondary);margin-bottom:12px;padding-bottom:8px;border-bottom:1px solid var(--border-color)">看板映射</div>
          <div id="trello-boards-list" style="display:flex;flex-direction:column;gap:12px">
            <div style="text-align:center;padding:20px;color:var(--text-secondary);font-size:13px">加载中...</div>
          </div>
        </div>
        
        <!-- Webhook 状态 -->
        <div style="margin-bottom:24px">
          <div style="font-size:12px;font-weight:600;color:var(--text-secondary);margin-bottom:12px;padding-bottom:8px;border-bottom:1px solid var(--border-color)">Webhook 状态</div>
          <div id="trello-webhooks-list" style="display:flex;flex-direction:column;gap:8px">
            <div style="text-align:center;padding:20px;color:var(--text-secondary);font-size:13px">加载中...</div>
          </div>
        </div>
        
        <!-- 同步队列 -->
        <div>
          <div style="font-size:12px;font-weight:600;color:var(--text-secondary);margin-bottom:12px;padding-bottom:8px;border-bottom:1px solid var(--border-color)">同步状态</div>
          <div id="trello-sync-status" style="padding:12px;background:var(--bg-primary);border-radius:8px;font-size:13px;color:var(--text-secondary)">
            加载中...
          </div>
        </div>
      </div>
      <div style="padding:16px 24px;border-top:1px solid var(--border-color);display:flex;justify-content:flex-end;gap:12px">
        <button onclick="testTrelloConnection()" class="btn btn-secondary" style="height:36px;padding:0 16px;border-radius:6px;font-size:13px;cursor:pointer">测试连接</button>
        <button onclick="syncAllWorkorders()" class="btn btn-secondary" style="height:36px;padding:0 16px;border-radius:6px;font-size:13px;cursor:pointer">同步所有工单</button>
        <button onclick="closeTrelloConfig()" class="btn btn-primary" style="height:36px;padding:0 16px;border-radius:6px;font-size:13px;cursor:pointer">关闭</button>
      </div>
    </div>
  `;
  document.body.appendChild(trelloModal);
  
  // 点击外部关闭
  trelloModal.addEventListener('click', (e) => {
    if (e.target === trelloModal) closeTrelloConfig();
  });
}

/**
 * 加载 Trello 连接状态
 */
async function loadTrelloStatus() {
  const statusEl = document.getElementById('trello-status');
  try {
    const res = await fetch('/api/trello/status');
    const data = await res.json();
    
    if (data.success && data.data) {
      const d = data.data;
      const dot = d.configured ? 
        '<span style="width:8px;height:8px;border-radius:50%;background:#22c55e"></span>' :
        '<span style="width:8px;height:8px;border-radius:50%;background:#ef4444"></span>';
      statusEl.innerHTML = `
        ${dot}
        <span style="font-size:13px">${d.configured ? '已连接 Trello' : '未配置 Trello API'}</span>
        ${d.lastSyncAt ? `<span style="margin-left:auto;font-size:12px;color:var(--text-secondary)">最后同步: ${new Date(d.lastSyncAt).toLocaleString()}</span>` : ''}
      `;
    } else {
      statusEl.innerHTML = '<span style="color:#ef4444">连接失败</span>';
    }
  } catch (e) {
    statusEl.innerHTML = '<span style="color:#ef4444">无法连接服务器</span>';
  }
}

/**
 * 加载 Trello 配置
 */
async function loadTrelloConfig() {
  const listEl = document.getElementById('trello-boards-list');
  try {
    const res = await fetch('/api/trello/config');
    const data = await res.json();
    
    if (data.success && data.data && data.data.length > 0) {
      listEl.innerHTML = data.data.map(cfg => `
        <div style="padding:12px;background:var(--bg-primary);border-radius:8px">
          <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">
            <span style="font-weight:600;font-size:13px">${XSS.escape(getTypeName(cfg.local_type))}</span>
            <span style="font-size:12px;color:var(--text-secondary)">${XSS.escape(cfg.trello_board_id || '未配置')}</span>
          </div>
          <div style="font-size:12px;color:var(--text-secondary)">
            列表映射: ${Object.keys(JSON.parse(cfg.trello_list_mapping || '{}')).length} 个状态
          </div>
        </div>
      `).join('');
    } else {
      listEl.innerHTML = '<div style="padding:20px;text-align:center;color:var(--text-secondary);font-size:13px">暂无配置</div>';
    }
  } catch (e) {
    listEl.innerHTML = '<div style="color:#ef4444">加载失败</div>';
  }
  
  // 加载 Webhook 状态
  loadWebhookStatus();
}

/**
 * 加载 Webhook 状态
 */
async function loadWebhookStatus() {
  const listEl = document.getElementById('trello-webhooks-list');
  try {
    const res = await fetch('/api/trello/webhooks');
    const data = await res.json();
    
    if (data.success && data.data && data.data.length > 0) {
      listEl.innerHTML = data.data.map(wh => `
        <div style="padding:10px 12px;background:var(--bg-primary);border-radius:6px;display:flex;align-items:center;gap:8px">
          <span style="width:6px;height:6px;border-radius:50%;background:${wh.active ? '#22c55e' : '#ef4444'}"></span>
          <span style="font-size:13px">${XSS.escape(wh.description || wh.callbackURL || '')}</span>
          <button onclick="deleteWebhook(XSS.escape(wh.id || ''))" style="margin-left:auto;padding:4px 8px;font-size:11px;background:#ef4444;color:white;border:none;border-radius:4px;cursor:pointer">删除</button>
        </div>
      `).join('');
    } else {
      listEl.innerHTML = '<div style="padding:12px;text-align:center;color:var(--text-secondary);font-size:13px">暂无注册的 Webhook</div>';
    }
  } catch (e) {
    listEl.innerHTML = '<div style="color:#ef4444">加载失败</div>';
  }
}

/**
 * 获取工单类型中文名
 */
function getTypeName(type) {
  const names = {
    'incident': '故障报修',
    'change': '变更申请',
    'access': '权限申请',
    'query': '问题咨询',
    'optimization': '优化建议',
    'default': '默认'
  };
  return names[type] || type;
}

/**
 * 测试 Trello 连接
 */
async function testTrelloConnection() {
  const statusEl = document.getElementById('trello-status');
  statusEl.innerHTML = '<span style="color:var(--text-secondary)">测试中...</span>';
  
  try {
    const res = await fetch('/api/trello/test');
    const data = await res.json();
    
    if (data.success) {
      statusEl.innerHTML = `<span style="color:#22c55e">✓ 连接成功，用户: ${XSS.escape(data.data.username || '')}</span>`;
    } else {
      statusEl.innerHTML = `<span style="color:#ef4444">✗ ${XSS.escape(data.error || '')}</span>`;
    }
  } catch (e) {
    statusEl.innerHTML = '<span style="color:#ef4444">✗ 无法连接</span>';
  }
}

/**
 * 同步所有工单到 Trello
 */
async function syncAllWorkorders() {
  const syncEl = document.getElementById('trello-sync-status');
  syncEl.innerHTML = '<span style="color:var(--text-secondary)">同步中...</span>';
  
  try {
    const res = await fetch('/api/trello/sync-all', { method: 'POST' });
    const data = await res.json();
    
    if (data.success) {
      syncEl.innerHTML = `<span style="color:#22c55e">✓ 已同步 ${data.data.results.filter(r => r.success).length}/${data.data.total} 个工单</span>`;
    } else {
      syncEl.innerHTML = `<span style="color:#ef4444">同步失败</span>`;
    }
  } catch (e) {
    syncEl.innerHTML = '<span style="color:#ef4444">同步失败</span>';
  }
}

/**
 * 删除 Webhook
 */
async function deleteWebhook(webhookId) {
  if (!confirm('确定删除此 Webhook？')) return;
  
  try {
    const res = await fetch(`/api/trello/webhooks/${webhookId}`, { method: 'DELETE' });
    const data = await res.json();
    
    if (data.success) {
      loadWebhookStatus();
    } else {
      alert('删除失败: ' + XSS.escape(data.error || ''));
    }
  } catch (e) {
    alert('删除失败');
  }
}

/**
 * 加载 Trello 看板列表
 */
async function loadTrelloBoards() {
  try {
    const res = await fetch('/api/trello/boards');
    const data = await res.json();
    return data.success ? data.data : [];
  } catch (e) {
    return [];
  }
}

// 页面加载后自动添加导航按钮
document.addEventListener('DOMContentLoaded', () => {
  injectTrelloConfigButton();
});

/**
 * 在配置管理页面注入 Trello 配置按钮
 */
/**
 * 在配置管理页面注入 Trello 配置按钮
 * 使用 MutationObserver 监听页面内容加载，确保动态内容也能正确注入
 */
function injectTrelloConfigButton() {
  const configPage = document.getElementById('page-config');
  if (!configPage) return;
  
  // 如果按钮已存在，跳过
  if (document.getElementById('trello-config-btn')) return;
  
  // 尝试注入按钮
  const doInject = () => {
    if (document.getElementById('trello-config-btn')) return;
    
    const configLayout = configPage.querySelector('.config-layout');
    if (!configLayout) return;
    
    const btn = document.createElement('button');
    btn.id = 'trello-config-btn';
    btn.className = 'btn btn-primary';
    btn.style.cssText = 'height:36px;padding:0 16px;border-radius:6px;display:inline-flex;align-items:center;gap:6px;margin-bottom:16px';
    btn.innerHTML = '🤝 Trello 集成配置';
    btn.onclick = openTrelloConfig;
    
    configLayout.parentNode.insertBefore(btn, configLayout);
  };
  
  // 如果 .config-layout 已存在，立即注入
  if (configPage.querySelector('.config-layout')) {
    doInject();
    return;
  }
  
  // 否则监听内容加载
  const observer = new MutationObserver((mutations, obs) => {
    if (configPage.querySelector('.config-layout')) {
      doInject();
      obs.disconnect();
    }
  });
  
  observer.observe(configPage, { childList: true, subtree: true });
  
  // 超时保护：5秒后自动断开观察者
  setTimeout(() => observer.disconnect(), 5000);
}
