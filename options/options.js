/**
 * Focal - Options Script
 * Handles settings page interactions
 */

// State
let trackedSites = [];
let settings = {};
let selectedColor = SITE_COLORS[0];

// DOM Elements
let sitesTableBody, sitesEmptyState;
let colorPicker;
let idleThresholdInput, idleThresholdValue;
let dailyGoalInput, matchSubdomainsInput, trackMediaInput;
let storageUsageEl;
let clearConfirmEl, clearConfirmInput, clearConfirmBtn, clearCancelBtn;
let lastFocusedElement = null;
let clearConfirmKeydownHandler = null;
let importBtn;

// Initialize
document.addEventListener('DOMContentLoaded', init);

/**
 * Initialize options page
 */
async function init() {
  // Get DOM elements
  sitesTableBody = document.getElementById('sitesTableBody');
  sitesEmptyState = document.getElementById('sitesEmptyState');
  colorPicker = document.getElementById('colorPicker');
  idleThresholdInput = document.getElementById('idleThreshold');
  idleThresholdValue = document.getElementById('idleThresholdValue');
  dailyGoalInput = document.getElementById('dailyGoal');
  matchSubdomainsInput = document.getElementById('matchSubdomains');
  trackMediaInput = document.getElementById('trackMedia');
  storageUsageEl = document.getElementById('storageUsage');
  clearConfirmEl = document.getElementById('clearConfirm');
  clearConfirmInput = document.getElementById('clearConfirmInput');
  clearConfirmBtn = document.getElementById('clearConfirmBtn');
  clearCancelBtn = document.getElementById('clearCancelBtn');
  importBtn = document.getElementById('importBtn');
  clearConfirmEl.setAttribute('aria-hidden', 'true');
  
  // Setup event listeners
  setupEventListeners();
  
  // Load data
  await loadData();
  
  // Update storage usage
  await updateStorageUsage();
}

/**
 * Setup event listeners
 */
function setupEventListeners() {
  // Add site button
  document.getElementById('addSiteBtn').addEventListener('click', addSite);
  
  // Color picker
  renderColorPicker();
  
  // Idle threshold
  idleThresholdInput.addEventListener('input', () => {
    idleThresholdValue.textContent = idleThresholdInput.value + 's';
  });
  idleThresholdInput.addEventListener('change', saveSettings);
  
  // Daily goal
  dailyGoalInput.addEventListener('change', saveSettings);
  
  // Match subdomains
  matchSubdomainsInput.addEventListener('change', saveSettings);
  
  // Track media
  trackMediaInput.addEventListener('change', saveSettings);
  
  // Export
  document.getElementById('exportBtn').addEventListener('click', exportData);
  
  // Import
  document.getElementById('importFile').addEventListener('change', importData);
  importBtn.addEventListener('click', () => {
    document.getElementById('importFile').click();
  });
  
  // Rebuild
  document.getElementById('rebuildBtn').addEventListener('click', rebuildData);
  
  // Clear
  document.getElementById('clearBtn').addEventListener('click', showClearConfirm);
  clearCancelBtn.addEventListener('click', hideClearConfirm);
  clearConfirmInput.addEventListener('input', handleClearInput);
  clearConfirmBtn.addEventListener('click', clearAllData);
}

/**
 * Load data
 */
async function loadData() {
  try {
    trackedSites = await window.FocalStorage.getTrackedSites();
    settings = await window.FocalStorage.getSettings();
    
    renderSitesTable();
    loadSettingsUI();
  } catch (error) {
    console.error('[Focal Options] Error loading data:', error);
  }
}

/**
 * Render color picker
 */
function renderColorPicker() {
  colorPicker.innerHTML = '';
  const fragment = document.createDocumentFragment();

  SITE_COLORS.forEach(color => {
    const button = document.createElement('button');
    const isSelected = color === selectedColor;
    button.type = 'button';
    button.className = `color-option${isSelected ? ' selected' : ''}`;
    button.style.background = color;
    button.setAttribute('data-color', color);
    button.setAttribute('role', 'radio');
    button.setAttribute('aria-checked', isSelected ? 'true' : 'false');
    button.setAttribute('aria-label', `Select color ${color}`);
    button.tabIndex = isSelected ? 0 : -1;
    button.addEventListener('click', () => {
      selectedColor = color;
      renderColorPicker();
    });
    button.addEventListener('keydown', (event) => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
      event.preventDefault();
      const currentIndex = SITE_COLORS.indexOf(color);
      const direction = (event.key === 'ArrowLeft' || event.key === 'ArrowUp') ? -1 : 1;
      const nextIndex = (currentIndex + direction + SITE_COLORS.length) % SITE_COLORS.length;
      selectedColor = SITE_COLORS[nextIndex];
      renderColorPicker();
      const nextButton = colorPicker.querySelector(`[data-color="${selectedColor}"]`);
      if (nextButton) nextButton.focus();
    });
    fragment.appendChild(button);
  });

  colorPicker.appendChild(fragment);
}

/**
 * Render sites table
 */
function renderSitesTable() {
  if (trackedSites.length === 0) {
    sitesTableBody.innerHTML = '';
    sitesEmptyState.classList.add('visible');
    return;
  }
  
  sitesEmptyState.classList.remove('visible');
  
  sitesTableBody.innerHTML = trackedSites.map(site => `
    <tr>
      <td>${escapeHtml(site.domain)}</td>
      <td>${escapeHtml(site.label || site.domain)}</td>
      <td>${CATEGORIES[site.category]?.label || 'Other'}</td>
      <td>
        <div class="color-cell">
          <div class="color-swatch" style="background: ${site.color}"></div>
        </div>
      </td>
      <td>
        <button class="remove-btn" data-id="${site.id}" aria-label="Remove ${escapeHtml(site.label || site.domain)}">Remove</button>
      </td>
    </tr>
  `).join('');
  
  // Add remove handlers
  sitesTableBody.querySelectorAll('.remove-btn').forEach(btn => {
    btn.addEventListener('click', () => removeSite(btn.dataset.id));
  });
}

/**
 * Add new site
 */
async function addSite() {
  const domainInput = document.getElementById('siteDomain');
  const labelInput = document.getElementById('siteLabel');
  const categorySelect = document.getElementById('siteCategory');
  
  let domain = domainInput.value.trim().toLowerCase();
  
  // Normalize domain
  domain = domain.replace(/^https?:\/\//, '');
  domain = domain.replace(/^www\./, '');
  domain = domain.split('/')[0];
  
  if (!domain) {
    alert('Please enter a domain');
    return;
  }
  
  // Validate domain format
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(domain)) {
    alert('Please enter a valid domain (e.g., github.com)');
    return;
  }
  
  // Check for duplicates
  const exists = trackedSites.some(s => 
    s.domain === domain || s.domain === 'www.' + domain
  );
  
  if (exists) {
    alert('This site is already tracked');
    return;
  }
  
  const site = {
    id: utils.generateUUID(),
    domain: domain,
    label: labelInput.value.trim() || domain,
    category: categorySelect.value,
    color: selectedColor,
    addedAt: Date.now()
  };
  
  try {
    trackedSites = await window.FocalStorage.addTrackedSite(site);
    renderSitesTable();
    chrome.runtime.sendMessage({ type: MESSAGE_TYPES.TRACKED_SITES_UPDATED });
    
    // Reset form
    domainInput.value = '';
    labelInput.value = '';
    categorySelect.value = 'deep-work';
    selectedColor = SITE_COLORS[0];
    renderColorPicker();
  } catch (error) {
    alert(error.message);
  }
}

/**
 * Remove site
 */
async function removeSite(siteId) {
  if (!confirm('Remove this site from tracking?')) return;
  
  try {
    trackedSites = await window.FocalStorage.removeTrackedSite(siteId);
    renderSitesTable();
    chrome.runtime.sendMessage({ type: MESSAGE_TYPES.TRACKED_SITES_UPDATED });
  } catch (error) {
    console.error('[Focal Options] Error removing site:', error);
  }
}

/**
 * Load settings into UI
 */
function loadSettingsUI() {
  idleThresholdInput.value = settings.idleThresholdSeconds || 60;
  idleThresholdValue.textContent = (settings.idleThresholdSeconds || 60) + 's';
  
  dailyGoalInput.value = (settings.dailyGoalMinutes || 240) / 60;
  
  matchSubdomainsInput.checked = settings.matchSubdomains !== false;
  trackMediaInput.checked = settings.trackMediaActivity || false;
}

/**
 * Save settings
 */
async function saveSettings() {
  try {
    settings.idleThresholdSeconds = parseInt(idleThresholdInput.value);
    settings.dailyGoalMinutes = parseFloat(dailyGoalInput.value) * 60;
    settings.matchSubdomains = matchSubdomainsInput.checked;
    settings.trackMediaActivity = trackMediaInput.checked;
    
    await window.FocalStorage.setSettings(settings);
    chrome.runtime.sendMessage({ type: MESSAGE_TYPES.SETTINGS_UPDATED, settings });
  } catch (error) {
    console.error('[Focal Options] Error saving settings:', error);
  }
}

/**
 * Export data
 */
async function exportData() {
  try {
    const data = await window.FocalStorage.exportData();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    
    const a = document.createElement('a');
    a.href = url;
    a.download = `focal-export-${utils.getDateString()}.json`;
    a.click();
    
    URL.revokeObjectURL(url);
  } catch (error) {
    console.error('[Focal Options] Error exporting data:', error);
    alert('Failed to export data');
  }
}

/**
 * Import data
 */
async function importData(event) {
  const file = event.target.files[0];
  if (!file) return;
  
  try {
    const text = await file.text();
    const data = JSON.parse(text);
    
    await window.FocalStorage.importData(data);
    
    // Reload data
    await loadData();
    await updateStorageUsage();
    chrome.runtime.sendMessage({ type: MESSAGE_TYPES.SETTINGS_UPDATED, settings });
    chrome.runtime.sendMessage({ type: MESSAGE_TYPES.TRACKED_SITES_UPDATED });
    
    alert('Data imported successfully');
  } catch (error) {
    console.error('[Focal Options] Error importing data:', error);
    alert('Failed to import data: ' + error.message);
  }
  
  // Reset file input
  event.target.value = '';
}

/**
 * Rebuild data
 */
async function rebuildData() {
  try {
    await window.FocalStorage.rebuildDailyTotals();
    alert('Daily totals rebuilt successfully');
  } catch (error) {
    console.error('[Focal Options] Error rebuilding data:', error);
    alert('Failed to rebuild data');
  }
}

/**
 * Show clear confirmation
 */
function showClearConfirm() {
  lastFocusedElement = document.activeElement;
  clearConfirmEl.classList.add('visible');
  clearConfirmEl.setAttribute('aria-hidden', 'false');
  clearConfirmInput.focus();

  clearConfirmKeydownHandler = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      hideClearConfirm();
      return;
    }

    if (event.key !== 'Tab') return;

    const focusable = [clearConfirmInput, clearConfirmBtn, clearCancelBtn].filter(el => !el.disabled);
    if (focusable.length === 0) return;

    const currentIndex = focusable.indexOf(document.activeElement);
    const nextIndex = event.shiftKey
      ? (currentIndex <= 0 ? focusable.length - 1 : currentIndex - 1)
      : (currentIndex === focusable.length - 1 ? 0 : currentIndex + 1);

    event.preventDefault();
    focusable[nextIndex].focus();
  };

  document.addEventListener('keydown', clearConfirmKeydownHandler);
}

/**
 * Hide clear confirmation
 */
function hideClearConfirm() {
  clearConfirmEl.classList.remove('visible');
  clearConfirmEl.setAttribute('aria-hidden', 'true');
  clearConfirmInput.value = '';
  clearConfirmBtn.disabled = true;
  if (clearConfirmKeydownHandler) {
    document.removeEventListener('keydown', clearConfirmKeydownHandler);
    clearConfirmKeydownHandler = null;
  }
  if (lastFocusedElement) {
    lastFocusedElement.focus();
    lastFocusedElement = null;
  }
}

/**
 * Handle clear input
 */
function handleClearInput() {
  clearConfirmBtn.disabled = clearConfirmInput.value !== 'DELETE';
}

/**
 * Clear all data
 */
async function clearAllData() {
  try {
    await window.FocalStorage.clearAllData();
    
    // Reload
    trackedSites = [];
    settings = {};
    renderSitesTable();
    loadSettingsUI();
    await updateStorageUsage();
    chrome.runtime.sendMessage({ type: MESSAGE_TYPES.CLEAR_ALL_DATA });
    chrome.runtime.sendMessage({ type: MESSAGE_TYPES.SETTINGS_UPDATED, settings });
    chrome.runtime.sendMessage({ type: MESSAGE_TYPES.TRACKED_SITES_UPDATED });
    
    hideClearConfirm();
    alert('All data cleared');
  } catch (error) {
    console.error('[Focal Options] Error clearing data:', error);
    alert('Failed to clear data');
  }
}

/**
 * Update storage usage display
 */
async function updateStorageUsage() {
  try {
    const usage = await window.FocalStorage.getStorageUsage();
    storageUsageEl.textContent = usage.bytesFormatted;
  } catch (error) {
    console.error('[Focal Options] Error getting storage usage:', error);
  }
}

/**
 * Escape HTML
 */
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}
