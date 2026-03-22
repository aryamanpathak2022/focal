/**
 * Focal - Storage
 * All chrome.storage read/write abstraction
 */

var STORAGE_KEYS = {
  TRACKED_SITES: 'trackedSites',
  SETTINGS: 'settings',
  SESSIONS: 'sessions',
  DAILY_TOTALS: 'dailyTotals',
  CURRENT_SESSION: 'currentSession',
  LAST_ACTIVE: 'lastActive'
};
var DEFAULT_SETTINGS = {
  idleThresholdSeconds: 60,
  trackingEnabled: true,
  dailyGoalMinutes: 240,
  workdayStart: '09:00',
  workdayEnd: '18:00',
  matchSubdomains: true,
  trackMediaActivity: false
};
var SESSION_KEEP_DAYS = 365;

// Import utilities (will be available globally when loaded)
var utils;
if (typeof require !== 'undefined') {
  utils = require('./utils.js');
} else if (typeof window !== 'undefined' && window.utils) {
  utils = window.utils;
}

/**
 * Get a value from storage
 * @param {string} key - Storage key
 * @returns {Promise<any>} Stored value
 */
async function getStorageItem(key) {
  try {
    const result = await chrome.storage.local.get(key);
    return result[key];
  } catch (error) {
    console.error('[Focal] Storage get error:', error);
    return null;
  }
}

/**
 * Set a value in storage
 * @param {string} key - Storage key
 * @param {any} value - Value to store
 * @returns {Promise<void>}
 */
async function setStorageItem(key, value) {
  try {
    await chrome.storage.local.set({ [key]: value });
  } catch (error) {
    console.error('[Focal] Storage set error:', error);
    throw error;
  }
}

/**
 * Get all tracked sites
 * @returns {Promise<Array>} Array of tracked sites
 */
async function getTrackedSites() {
  const sites = await getStorageItem(STORAGE_KEYS.TRACKED_SITES);
  return sites || [];
}

/**
 * Set tracked sites
 * @param {Array} sites - Array of tracked sites
 * @returns {Promise<void>}
 */
async function setTrackedSites(sites) {
  await setStorageItem(STORAGE_KEYS.TRACKED_SITES, sites);
}

/**
 * Add a new tracked site
 * @param {object} site - Site object
 * @returns {Promise<Array>} Updated sites array
 */
async function addTrackedSite(site) {
  const sites = await getTrackedSites();
  
  // Check for duplicates
  const exists = sites.some(s => 
    utils.domainsMatch(s.domain, site.domain, true)
  );
  
  if (exists) {
    throw new Error('Site already tracked');
  }
  
  sites.push(site);
  await setTrackedSites(sites);
  return sites;
}

/**
 * Remove a tracked site
 * @param {string} siteId - Site ID to remove
 * @returns {Promise<Array>} Updated sites array
 */
async function removeTrackedSite(siteId) {
  const sites = await getTrackedSites();
  const filtered = sites.filter(s => s.id !== siteId);
  await setTrackedSites(filtered);
  return filtered;
}

/**
 * Update a tracked site
 * @param {string} siteId - Site ID
 * @param {object} updates - Fields to update
 * @returns {Promise<Array>} Updated sites array
 */
async function updateTrackedSite(siteId, updates) {
  const sites = await getTrackedSites();
  const index = sites.findIndex(s => s.id === siteId);
  
  if (index !== -1) {
    sites[index] = { ...sites[index], ...updates };
    await setTrackedSites(sites);
  }
  
  return sites;
}

/**
 * Get settings
 * @returns {Promise<object>} Settings object
 */
async function getSettings() {
  const settings = await getStorageItem(STORAGE_KEYS.SETTINGS);
  return { ...DEFAULT_SETTINGS, ...settings };
}

/**
 * Set settings
 * @param {object} settings - Settings object
 * @returns {Promise<void>}
 */
async function setSettings(settings) {
  const current = await getSettings();
  await setStorageItem(STORAGE_KEYS.SETTINGS, { ...current, ...settings });
}

/**
 * Get sessions, optionally filtered by date range
 * @param {object} dateRange - Optional { from, to } date strings
 * @returns {Promise<Array>} Sessions array
 */
async function getSessions(dateRange = null) {
  const sessions = await getStorageItem(STORAGE_KEYS.SESSIONS) || [];
  
  if (!dateRange) return sessions;
  
  return sessions.filter(s => {
    if (dateRange.from && s.date < dateRange.from) return false;
    if (dateRange.to && s.date > dateRange.to) return false;
    return true;
  });
}

/**
 * Upsert a session (insert or update by id)
 * @param {object} session - Session object
 * @returns {Promise<void>}
 */
async function upsertSession(session) {
  const sessions = await getSessions();
  const index = sessions.findIndex(s => s.id === session.id);
  
  if (index !== -1) {
    sessions[index] = { ...sessions[index], ...session };
  } else {
    sessions.push(session);
  }
  
  await setStorageItem(STORAGE_KEYS.SESSIONS, sessions);
}

/**
 * Get current active session
 * @returns {Promise<object|null>} Current session or null
 */
async function getCurrentSession() {
  return await getStorageItem(STORAGE_KEYS.CURRENT_SESSION);
}

/**
 * Set current active session
 * @param {object|null} session - Session object or null
 * @returns {Promise<void>}
 */
async function setCurrentSession(session) {
  await setStorageItem(STORAGE_KEYS.CURRENT_SESSION, session);
}

/**
 * Get daily totals
 * @param {number} days - Number of days to fetch
 * @returns {Promise<object>} Daily totals object
 */
async function getDailyTotals(days = 30) {
  const totals = await getStorageItem(STORAGE_KEYS.DAILY_TOTALS) || {};
  
  if (!days) return totals;
  
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - days);
  const cutoff = cutoffDate.toISOString().split('T')[0];
  
  const filtered = {};
  for (const [date, data] of Object.entries(totals)) {
    if (date >= cutoff) {
      filtered[date] = data;
    }
  }
  
  return filtered;
}

/**
 * Rebuild daily totals from raw sessions
 * @returns {Promise<object>} New daily totals
 */
async function rebuildDailyTotals() {
  const sessions = await getSessions();
  const totals = {};
  
  for (const session of sessions) {
    if (!session.date || !session.durationMs) continue;
    
    if (!totals[session.date]) {
      totals[session.date] = {
        totalMs: 0,
        byDomain: {},
        sessionCount: 0
      };
    }
    
    totals[session.date].totalMs += session.durationMs;
    totals[session.date].sessionCount += 1;
    
    if (!totals[session.date].byDomain[session.domain]) {
      totals[session.date].byDomain[session.domain] = 0;
    }
    totals[session.date].byDomain[session.domain] += session.durationMs;
  }
  
  await setStorageItem(STORAGE_KEYS.DAILY_TOTALS, totals);
  return totals;
}

/**
 * Prune old sessions
 * @param {number} keepDays - Days to keep
 * @returns {Promise<number>} Number of sessions removed
 */
async function pruneOldSessions(keepDays = SESSION_KEEP_DAYS) {
  const sessions = await getSessions();
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - keepDays);
  const cutoff = cutoffDate.toISOString().split('T')[0];
  
  const filtered = sessions.filter(s => s.date >= cutoff);
  const removed = sessions.length - filtered.length;
  
  await setStorageItem(STORAGE_KEYS.SESSIONS, filtered);
  return removed;
}

/**
 * Get storage usage
 * @returns {Promise<object>} Usage info
 */
async function getStorageUsage() {
  try {
    const bytesInUse = await chrome.storage.local.getBytesInUse();
    const quotaMB = 10; // Chrome gives 10MB for local storage
    return {
      bytes: bytesInUse,
      bytesFormatted: (bytesInUse / 1024 / 1024).toFixed(2) + ' MB',
      quotaMB: quotaMB,
      percentUsed: Math.round((bytesInUse / (quotaMB * 1024 * 1024)) * 100)
    };
  } catch (error) {
    console.error('[Focal] Storage usage error:', error);
    return { bytes: 0, bytesFormatted: '0 MB', quotaMB: 10, percentUsed: 0 };
  }
}

/**
 * Export all data
 * @returns {Promise<object>} All data for export
 */
async function exportData() {
  const sites = await getTrackedSites();
  const settings = await getSettings();
  const sessions = await getSessions();
  const dailyTotals = await getDailyTotals();
  
  return {
    exportDate: new Date().toISOString(),
    version: '1.0.0',
    sites,
    settings,
    sessions,
    dailyTotals
  };
}

/**
 * Import data
 * @param {object} data - Data to import
 * @returns {Promise<void>}
 */
async function importData(data) {
  if (!data || !data.sessions) {
    throw new Error('Invalid import data');
  }
  
  // Merge sessions (dedupe by id)
  const existingSessions = await getSessions();
  const existingIds = new Set(existingSessions.map(s => s.id));
  
  const newSessions = data.sessions.filter(s => !existingIds.has(s.id));
  const merged = [...existingSessions, ...newSessions];
  
  await setStorageItem(STORAGE_KEYS.SESSIONS, merged);
  
  // Import sites if provided
  if (data.sites && Array.isArray(data.sites)) {
    const existingSites = await getTrackedSites();
    const existingDomains = new Set(existingSites.map(s => s.domain));
    
    const newSites = data.sites.filter(s => !existingDomains.has(s.domain));
    await setTrackedSites([...existingSites, ...newSites]);
  }

  if (data.settings && typeof data.settings === 'object') {
    await setSettings(data.settings);
  }
  
  // Rebuild totals after import
  await rebuildDailyTotals();
}

/**
 * Clear all data
 * @returns {Promise<void>}
 */
async function clearAllData() {
  await chrome.storage.local.clear();
}

/**
 * Check if a domain is tracked
 * @param {string} domain - Domain to check
 * @returns {Promise<object|null>} Tracked site or null
 */
async function isDomainTracked(domain) {
  const sites = await getTrackedSites();
  const settings = await getSettings();
  
  for (const site of sites) {
    if (utils.domainsMatch(domain, site.domain, settings.matchSubdomains)) {
      return site;
    }
  }
  
  return null;
}

// Export functions to global scope for use in other files
if (typeof window !== 'undefined') {
  window.FocalStorage = {
    getStorageItem,
    setStorageItem,
    getTrackedSites,
    setTrackedSites,
    addTrackedSite,
    removeTrackedSite,
    updateTrackedSite,
    getSettings,
    setSettings,
    getSessions,
    upsertSession,
    getCurrentSession,
    setCurrentSession,
    getDailyTotals,
    rebuildDailyTotals,
    pruneOldSessions,
    getStorageUsage,
    exportData,
    importData,
    clearAllData,
    isDomainTracked
  };
}
