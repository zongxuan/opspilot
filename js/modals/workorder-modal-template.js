// workorder-modal-template.js — Workorder modal HTML template + lazy DOM
const WORKORDER_MODAL_HTML = `id="workorderModal" style="display:none;position:fixed;top:0;left:0;right:0;bottom:0;z-index:200;background:rgba(0,0,0,0.6);backdrop-filter:blur(4px);align-items:center;justify-content:center"><div style="background:var(--bg-secondary);border:1px solid var(--border-color);border-radius:16px;width:720px;max-height:85vh;overflow:hidden;display:flex;flex-direction:column"><div style="padding:20px 24px;border-bottom:1px solid var(--border-color);display:flex;align-items:center;justify-content:space-between"><h3 id="wo-modal-title" style="font-size:16px;font-weight:600">新建工单</h3><button onclick="closeWorkorderModal()" style="width:32px;height:32px;border-radius:50%;display:flex;align-items:center;justify-content:center;color:var(--text-secondary);transition:all 0.15s;background:none;border:none;cursor:pointer"><svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" x2="6" y1="6" y2="18"/><line x1="6" x2="18" y1="6" y2="18"/></svg></button></div><div style="padding:24px;overflow-y:auto;flex:1"><form id="workorderForm" onsubmit="handleWorkorderSubmit(event)"><input type="hidden" id="wo-form-id"><div style="font-size:12px;font-weight:600;color:var(--text-secondary);margin-bottom:12px;padding-bottom:8px;border-bottom:1px solid var(--border-color)">基本信息</div><div style="display:grid;grid-template-columns:1fr 1fr;gap:16px"><div><label style="display:block;font-size:13px;color:var(--text-secondary);margin-bottom:8px">工单标题 *</label><input type="text" id="wo-form-title" required style="width:100%;height:40px;background:var(--bg-primary);border:1px solid var(--border-color);border-radius:var(--radius-sm);padding:0 12px;color:var(--text-primary);font-size:13px"></div><div><label style="display:block;font-size:13px;color:var(--text-secondary);margin-bottom:8px">工单类型 *</label><select id="wo-form-type" required style="width:100%;height:40px;background:var(--bg-primary);border:1px solid var(--border-color);border-radius:var(--radius-sm);padding:0 12px;color:var(--text-primary);font-size:13px"><option value="">-- 选择类型 --</option><option value="incident">故障报修</option><option value="change">变更申请</option><option value="access">权限申请</option><option value="query">问题咨询</option><option value="optimization">优化建议</option></select></div><div><label style="display:block;font-size:13px;color:var(--text-secondary);margin-bottom:8px">优先级</label><select id="wo-form-priority" style="width:100%;height:40px;background:var(--bg-primary);border:1px solid var(--border-color);border-radius:var(--radius-sm);padding:0 12px;color:var(--text-primary);font-size:13px"><option value="low">低</option><option value="medium" selected>中</option><option value="high">高</option><option value="urgent">紧急</option></select></div><div><label style="display:block;font-size:13px;color:var(--text-secondary);margin-bottom:8px">指定处理人</label><input type="text" id="wo-form-assignee" placeholder="输入处理人姓名" style="width:100%;height:40px;background:var(--bg-primary);border:1px solid var(--border-color);border-radius:var(--radius-sm);padding:0 12px;color:var(--text-primary);font-size:13px"></div><div><label style="display:block;font-size:13px;color:var(--text-secondary);margin-bottom:8px">期望完成日期</label><input type="date" id="wo-form-due-date" style="width:100%;height:40px;background:var(--bg-primary);border:1px solid var(--border-color);border-radius:var(--radius-sm);padding:0 12px;color:var(--text-primary);font-size:13px"></div><div><label style="display:block;font-size:13px;color:var(--text-secondary);margin-bottom:8px">关联资产</label><input type="text" id="wo-form-asset" placeholder="输入资产编号或名称" style="width:100%;height:40px;background:var(--bg-primary);border:1px solid var(--border-color);border-radius:var(--radius-sm);padding:0 12px;color:var(--text-primary);font-size:13px"></div></div><div style="margin-top:16px"><label style="display:block;font-size:13px;color:var(--text-secondary);margin-bottom:8px">工单描述 *</label><textarea id="wo-form-description" required rows="5" placeholder="请详细描述工单内容..." style="width:100%;background:var(--bg-primary);border:1px solid var(--border-color);border-radius:var(--radius-sm);padding:10px 12px;color:var(--text-primary);font-size:13px;resize:vertical"></textarea></div><div id="wo-form-handler-section" style="display:none;margin-top:16px"><div style="font-size:12px;font-weight:600;color:var(--text-secondary);margin-bottom:12px;padding-bottom:8px;border-bottom:1px solid var(--border-color)">处理记录</div><div id="wo-handler-records" style="max-height:200px;overflow-y:auto"></div></div><div id="wo-form-response-section" style="display:none;margin-top:16px"><div style="font-size:12px;font-weight:600;color:var(--text-secondary);margin-bottom:12px;padding-bottom:8px;border-bottom:1px solid var(--border-color)">处理响应</div><textarea id="wo-form-response" rows="3" placeholder="输入处理说明或解决方案..." style="width:100%;background:var(--bg-primary);border:1px solid var(--border-color);border-radius:var(--radius-sm);padding:10px 12px;color:var(--text-primary);font-size:13px;resize:vertical"></textarea><div style="margin-top:12px"><select id="wo-form-next-status" style="height:36px;background:var(--bg-primary);border:1px solid var(--border-color);border-radius:var(--radius-sm);padding:0 12px;color:var(--text-primary);font-size:13px"><option value="processing">处理中</option><option value="pending_verify">待验收</option><option value="resolved">已完成</option><option value="closed">已关闭</option></select></div></div></form></div><div style="padding:16px 24px;border-top:1px solid var(--border-color);display:flex;justify-content:flex-end;gap:12px"><button class="btn btn-secondary" onclick="closeWorkorderModal()">取消</button><button id="wo-form-submit-btn" class="btn btn-primary" onclick="document.getElementById('workorderForm').requestSubmit()">提交工单</button></div></div>`;

/**
 * Ensure workorderModal exists in DOM (lazy creation).
 */
function ensureWorkorderModal() {
  let el = document.getElementById('workorderModal');
  if (!el) {
    document.body.insertAdjacentHTML('beforeend', WORKORDER_MODAL_HTML);
  }
  return document.getElementById('workorderModal');
}

/**
 * Open workorder modal.
 * If workorderId is provided, load existing workorder; otherwise open blank form.
 */
async function openWorkorderModal(workorderId) {
  ensureWorkorderModal();
  // Delegate to original openWorkorderModal in js/extracted/workorder.js
  // That function already exists and uses document.getElementById('workorderModal')
  // We just need to call it — the modal now exists
  if (workorderId) {
    await window._openWorkorderModalImpl(workorderId);
  } else {
    // Blank form for new workorder
    const titleEl = document.getElementById('wo-modal-title');
    const form = document.getElementById('workorderForm');
    const handlerSection = document.getElementById('wo-form-handler-section');
    const responseSection = document.getElementById('wo-form-response-section');
    const submitBtn = document.getElementById('wo-form-submit-btn');
    titleEl.textContent = '新建工单';
    form.reset();
    document.getElementById('wo-form-id').value = '';
    handlerSection.style.display = 'none';
    responseSection.style.display = 'none';
    submitBtn.style.display = 'inline-block';
    document.getElementById('workorderModal').style.display = 'flex';
  }
}
