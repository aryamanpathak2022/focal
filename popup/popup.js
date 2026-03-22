/**
 * Focal - Popup Script
 * Handles popup UI interactions and data display
 */

// Wait for DOM to be ready
document.addEventListener('DOMContentLoaded', init);

// DOM Elements
let totalTimeEl, progressFillEl, progressBarEl, goalTextEl;
let statusBadgeEl, currentSiteEl;
let breakdownListEl, moreLinkEl, moreCountEl;
let toggleBtnEl, streakStatEl, weekStatEl;

// State
let settings = null;
let isTracking = true;
let activeSession = null;

/**
 * Initialize the popup
 */
async function init() {
  // Get DOM elements
  totalTimeEl = document.getElementById('totalTime');
  progressFillEl = document.getElementById('progressFill');
  progressBarEl = document.getElementById('progressBar');
  goalTextEl = document.getElementById('goalText');
  statusBadgeEl = document.getElementById('statusBadge');
  currentSiteEl = document.getElementById('currentSite');
  breakdownListEl = document.getElementById('breakdownList');
  moreLinkEl = document.getElementById('moreLink');
  moreCountEl = document.getElementById('moreCount');
  toggleBtnEl = document.getElementById('toggleBtn');
  streakStatEl = document.getElementById('streakStat');
  weekStatEl = document.getElementById('weekStat');
  
  // Setup event listeners
  setupEventListeners();
  
  // Load data
  await loadData();
  
  // Start refresh interval
  setInterval(loadData, 30000); // Refresh every 30 seconds
}

/**
 * Setup event listeners
 */
function setupEventListeners() {
  // Settings button
  document.getElementById('settingsBtn').addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });
  
  // Dashboard button
  document.getElementById('dashboardBtn').addEventListener('click', () => {
    chrome.tabs.create({ url: '../dashboard/dashboard.html' });
  });
  
  // Toggle tracking button
  toggleBtnEl.addEventListener('click', toggleTracking);
  
  // More link
  moreLinkEl.addEventListener('click', () => {
    chrome.tabs.create({ url: '../dashboard/dashboard.html' });
  });
}

/**
 * Load all data
 */
async function loadData() {
  try {
    // Load settings
    settings = await window.FocalStorage.getSettings();

    const trackingStatus = await chrome.runtime.sendMessage({ type: 'GET_TRACKING_STATUS' });
    activeSession = trackingStatus?.session || null;
    
    // Load today's data
    const dailyTotals = await window.FocalStorage.getDailyTotals(1);
    const today = utils.getDateString();
    let todayData = dailyTotals[today] || { totalMs: 0, byDomain: {} };
    todayData = applyActiveSessionToTodayData(todayData, activeSession);
    
    // Get tracked sites for labels
    const trackedSites = await window.FocalStorage.getTrackedSites();
    const siteMap = {};
    trackedSites.forEach(s => { siteMap[s.domain] = s; });
    
    // Update UI
    updateTodayTotal(todayData);
    await updateTrackingStatus(trackingStatus);
    updateBreakdown(todayData, siteMap);
    await updateStats();
    updateToggleButton();
    
  } catch (error) {
    console.error('[Focal Popup] Error loading data:', error);
  }
}

/**
 * Update today's total display
 */
function updateTodayTotal(todayData) {
  const totalMs = todayData.totalMs || 0;
  const goalMinutes = settings?.dailyGoalMinutes || 240;
  const goalMs = goalMinutes * 60 * 1000;
  
  // Update total time
  totalTimeEl.textContent = utils.formatTime(totalMs);
  
  // Update progress bar
  const percentage = Math.min(100, (totalMs / goalMs) * 100);
  progressFillEl.style.width = percentage + '%';
  if (progressBarEl) {
    progressBarEl.setAttribute('aria-valuenow', Math.round(percentage).toString());
  }
  
  // Update goal text
  const goalHours = (goalMinutes / 60).toFixed(1);
  goalTextEl.textContent = `${utils.formatTime(totalMs)} of ${goalHours}h goal`;
}

/**
 * Update tracking status
 */
async function updateTrackingStatus(status = null) {
  try {
    const response = status || await chrome.runtime.sendMessage({ type: 'GET_TRACKING_STATUS' });
    
  if (response && response.isTracking && response.session) {
    // Currently tracking
    statusBadgeEl.classList.add('tracking');
    statusBadgeEl.querySelector('.status-text').textContent = 'TRACKING';
    
    const domain = response.session.domain;
    const startTs = response.session.startTs;
    const lastActivityTs = response.session.lastActivityTs || startTs;
    const duration = Math.max(0, lastActivityTs - startTs);
    
    currentSiteEl.textContent = `${domain} · ${utils.formatTime(duration)} active`;
  } else {
      // Not tracking
      statusBadgeEl.classList.remove('tracking');
      statusBadgeEl.querySelector('.status-text').textContent = 'PAUSED';
      currentSiteEl.textContent = '';
    }
    
    activeSession = response?.session || null;
    isTracking = response?.settings?.trackingEnabled !== false;
    
  } catch (error) {
    console.error('[Focal Popup] Error getting tracking status:', error);
    statusBadgeEl.classList.remove('tracking');
    statusBadgeEl.querySelector('.status-text').textContent = 'PAUSED';
  }
}

function getActiveSessionDurationMs(session) {
  if (!session || !session.startTs) return 0;
  const lastActivityTs = session.lastActivityTs || session.startTs;
  const idleMs = (settings?.idleThresholdSeconds || 60) * 1000;
  const now = Date.now();
  const effectiveEndTs = (now - lastActivityTs) <= idleMs ? now : lastActivityTs;
  return Math.max(0, effectiveEndTs - session.startTs);
}

function applyActiveSessionToTodayData(todayData, session) {
  const durationMs = getActiveSessionDurationMs(session);
  if (!durationMs || !session?.domain) return todayData;
  const merged = {
    ...todayData,
    byDomain: { ...(todayData.byDomain || {}) }
  };
  merged.totalMs = (merged.totalMs || 0) + durationMs;
  if (session.domain) {
    merged.byDomain[session.domain] = (merged.byDomain[session.domain] || 0) + durationMs;
  }
  return merged;
}

/**
 * Update breakdown list
 */
function updateBreakdown(todayData, siteMap) {
  const byDomain = todayData.byDomain || {};
  const entries = Object.entries(byDomain);
  
  if (entries.length === 0) {
    breakdownListEl.innerHTML = '<div class="empty-state">No tracked time yet today</div>';
    moreLinkEl.style.display = 'none';
    return;
  }
  
  // Sort by duration
  entries.sort((a, b) => b[1] - a[1]);
  
  // Show top 5
  const maxShow = 5;
  const showEntries = entries.slice(0, maxShow);
  const remaining = entries.length - maxShow;
  
  breakdownListEl.innerHTML = showEntries.map(([domain, ms]) => {
    const site = siteMap[domain];
    const label = site?.label || domain;
    return `
      <div class="breakdown-item">
        <span class="site-name">${escapeHtml(label)}</span>
        <span class="separator"></span>
        <span class="site-time">${utils.formatTime(ms)}</span>
      </div>
    `;
  }).join('');
  
  if (remaining > 0) {
    moreCountEl.textContent = `+${remaining}`;
    moreLinkEl.style.display = 'block';
  } else {
    moreLinkEl.style.display = 'none';
  }
}

/**
 * Update stats (streak and week total)
 */
async function updateStats() {
  try {
    // Calculate streak
    const dailyTotals = await window.FocalStorage.getDailyTotals(365);
    const goalMinutes = settings?.dailyGoalMinutes || 240;
    const goalMs = goalMinutes * 60 * 1000;
    
    let streak = 0;
    let checkDate = new Date();
    
    while (true) {
      const dateStr = checkDate.toISOString().split('T')[0];
      const dayData = dailyTotals[dateStr];
      
      if (dayData && dayData.totalMs >= goalMs * 0.5) {
        streak++;
        checkDate.setDate(checkDate.getDate() - 1);
      } else {
        break;
      }
    }
    
    streakStatEl.textContent = `Streak: ${streak} day${streak !== 1 ? 's' : ''}`;
    
    // Calculate week total
    const weekRange = utils.getDateRange(7);
    const weekSessions = await window.FocalStorage.getSessions(weekRange);
    let weekTotal = 0;
    weekSessions.forEach(s => { weekTotal += s.durationMs || 0; });
    
    weekStatEl.textContent = `Week: ${utils.formatTime(weekTotal)}`;
    
  } catch (error) {
    console.error('[Focal Popup] Error updating stats:', error);
  }
}

/**
 * Toggle tracking on/off
 */
async function toggleTracking() {
  try {
    settings.trackingEnabled = !settings.trackingEnabled;
    await window.FocalStorage.setSettings(settings);
    chrome.runtime.sendMessage({ type: MESSAGE_TYPES.SETTINGS_UPDATED, settings });
    isTracking = settings.trackingEnabled;
    updateToggleButton();
    await updateTrackingStatus();
  } catch (error) {
    console.error('[Focal Popup] Error toggling tracking:', error);
  }
}

/**
 * Update toggle button state
 */
function updateToggleButton() {
  if (isTracking) {
    toggleBtnEl.textContent = 'PAUSE TRACKING';
    toggleBtnEl.classList.remove('paused');
  } else {
    toggleBtnEl.textContent = 'RESUME TRACKING';
    toggleBtnEl.classList.add('paused');
  }
}

/**
 * Escape HTML to prevent XSS
 */
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}
