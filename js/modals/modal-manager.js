// modal-manager.js — Unified modal lifecycle manager
// Loads after all extracted/*.js scripts; patches open/close to support lazy DOM.
// Provides: ensureAssetModal(), ensureWorkorderModal()

/**
 * Asset modal lifecycle.
 * openAssetModal(type, assetId):
 *   type = 'create' → blank form for new asset
 *   type = 'edit'   → load existing asset by ID
 */
function openAssetModal(type, assetId) {
  ensureAssetModal();
  if (type === 'create') {
    if (typeof window.openCreateModal === 'function') {
      window.openCreateModal();
    }
  } else if (type === 'edit' && assetId) {
    if (typeof window.openEditModal === 'function') {
      window.openEditModal(assetId);
    }
  }
}

function closeAssetModal() {
  if (typeof window.closeModal === 'function') {
    window.closeModal();
  } else {
    var el = document.getElementById('assetModal');
    if (el) el.style.display = 'none';
  }
}

/**
 * Workorder modal lifecycle.
 * openWorkorderModalById(workorderId):
 *   null/undefined → blank form for new workorder
 *   number/string  → load existing workorder
 */
function openWorkorderModalById(workorderId) {
  ensureWorkorderModal();
  if (typeof window.openWorkorderModal === 'function') {
    window.openWorkorderModal(workorderId);
  }
}

function closeWorkorderModalById() {
  if (typeof window.closeWorkorderModal === 'function') {
    window.closeWorkorderModal();
  } else {
    var el = document.getElementById('workorderModal');
    if (el) el.style.display = 'none';
  }
}
