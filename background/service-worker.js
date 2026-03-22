/**
 * Focal - Background Service Worker
 * Core tracking engine - manages active sessions, handles heartbeats
 */

importScripts('../shared/constants.js', '../shared/utils.js');

// Global state
let activeSession = null;
let lastActiveTabId = null;
let lastSessionPersistTs = 0;

function shouldSkipTabUrl(url) {
  if (!url) return true;
  return url.startsWith('chrome://') || url.startsWith('about:') || url.startsWith('edge://');
}

async function maybePersistActiveSession(force = false) {
  if (!activeSession) return;
  const now = Date.now();
  if (force || (now - lastSessionPersistTs) >= STORAGE_WRITE_INTERVAL_MS) {
    lastSessionPersistTs = now;
    await setCurrentSession(activeSession);
  }
}

async function applyIdleDetectionInterval() {
  const settings = await getSettings();
  const idleSeconds = Math.max(15, settings.idleThresholdSeconds || DEFAULT_SETTINGS.idleThresholdSeconds);
  chrome.idle.setDetectionInterval(idleSeconds);
}

async function broadcastToTabs(message) {
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (!tab.id || tab.incognito || shouldSkipTabUrl(tab.url)) continue;
    try {
      await chrome.tabs.sendMessage(tab.id, message);
    } catch (error) {
    }
  }
}

// Storage helpers
async function getStorageItem(key) {
  try {
    const result = await chrome.storage.local.get(key);
    return result[key];
  } catch (error) {
    console.error('[Focal] Storage get error:', error);
    return null;
  }
}

async function setStorageItem(key, value) {
  try {
    await chrome.storage.local.set({ [key]: value });
  } catch (error) {
    console.error('[Focal] Storage set error:', error);
  }
}

async function getTrackedSites() {
  const sites = await getStorageItem(STORAGE_KEYS.TRACKED_SITES);
  return sites || [];
}

async function getSettings() {
  const settings = await getStorageItem(STORAGE_KEYS.SETTINGS);
  return { ...DEFAULT_SETTINGS, ...settings };
}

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

async function getSessions(dateRange) {
  const sessions = await getStorageItem(STORAGE_KEYS.SESSIONS) || [];
  if (!dateRange) return sessions;
  return sessions.filter(s => {
    if (dateRange.from && s.date < dateRange.from) return false;
    if (dateRange.to && s.date > dateRange.to) return false;
    return true;
  });
}

async function upsertSession(session) {
  const sessions = await getSessions();
  const index = sessions.findIndex(s => s.id === session.id);
  if (index !== -1) {
    sessions[index] = { ...sessions[index], ...session };
  } else {
    sessions.push(session);
  }
  await setStorageItem(STORAGE_KEYS.SESSIONS, sessions);
  await rebuildDailyTotals();
}

async function getCurrentSession() {
  return await getStorageItem(STORAGE_KEYS.CURRENT_SESSION);
}

async function setCurrentSession(session) {
  await setStorageItem(STORAGE_KEYS.CURRENT_SESSION, session);
}

async function getDailyTotals(days) {
  const totals = await getStorageItem(STORAGE_KEYS.DAILY_TOTALS) || {};
  if (!days) return totals;
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - days);
  const cutoff = cutoffDate.toISOString().split('T')[0];
  const filtered = {};
  for (const [date, data] of Object.entries(totals)) {
    if (date >= cutoff) filtered[date] = data;
  }
  return filtered;
}

async function rebuildDailyTotals() {
  const sessions = await getSessions();
  const totals = {};
  for (const session of sessions) {
    if (!session.date || !session.durationMs) continue;
    if (!totals[session.date]) {
      totals[session.date] = { totalMs: 0, byDomain: {}, sessionCount: 0 };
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

// Event Handlers
async function handleTabActivated(activeInfo) {
  const tabId = activeInfo.tabId;
  if (lastActiveTabId === tabId) return;
  await new Promise(resolve => setTimeout(resolve, TAB_SWITCH_DEBOUNCE_MS));
  try {
    const tab = await chrome.tabs.get(tabId);
    if (tab.incognito || shouldSkipTabUrl(tab.url)) return;
    if (tab.url) {
      const domain = utils.parseDomain(tab.url);
      if (activeSession && activeSession.domain === domain && activeSession.tabId === tabId) {
        lastActiveTabId = tabId;
        return;
      }
      if (activeSession && activeSession.domain !== domain) {
        await endCurrentSession();
      }
      await startSessionForDomain(domain, tab.url, tabId);
      lastActiveTabId = tabId;
    }
  } catch (error) {
    console.error('[Focal] Error:', error);
  }
}

async function handleTabUpdated(tabId, changeInfo, tab) {
  if (changeInfo.url || changeInfo.status === 'complete') {
    if (tabId === lastActiveTabId && tab.url) {
      if (tab.incognito || shouldSkipTabUrl(tab.url)) return;
      const domain = utils.parseDomain(tab.url);
      if (activeSession && activeSession.domain !== domain) {
        await endCurrentSession();
        await startSessionForDomain(domain, tab.url, tabId);
      }
    }
  }
}

async function handleTabRemoved(tabId) {
  if (tabId === lastActiveTabId) {
    await endCurrentSession();
    lastActiveTabId = null;
  }
}

async function handleWindowFocusChanged(windowId) {
  if (windowId === chrome.windows.WINDOW_ID_NONE) {
    await endCurrentSession();
  } else {
    try {
      const tabs = await chrome.tabs.query({ active: true, windowId: windowId });
      if (tabs[0] && tabs[0].url) {
        if (tabs[0].incognito || shouldSkipTabUrl(tabs[0].url)) return;
        const domain = utils.parseDomain(tabs[0].url);
        if (activeSession && activeSession.domain === domain && activeSession.tabId === tabs[0].id) {
          lastActiveTabId = tabs[0].id;
          return;
        }
        await startSessionForDomain(domain, tabs[0].url, tabs[0].id);
      }
    } catch (error) {
      console.error('[Focal] Error:', error);
    }
  }
}

async function handleIdleStateChanged(state) {
  if (state === 'idle' || state === 'locked') {
    await endCurrentSession();
  }
}

async function handleAlarm(alarm) {
  if (alarm.name === 'nightly-rebuild') {
    await rebuildDailyTotals();
  }
}

async function handleInstalled(details) {
  if (details.reason === 'install') {
    chrome.runtime.openOptionsPage();
  } else if (details.reason === 'update') {
    await rebuildDailyTotals();
  }
}

async function handleMessage(message, sender, sendResponse) {
  const type = message.type;
  if (type === MESSAGE_TYPES.ACTIVITY_HEARTBEAT) {
    await handleHeartbeat(message, sender.tab);
  } else if (type === MESSAGE_TYPES.IS_TRACKED_DOMAIN) {
    const domain = utils.parseDomain(sender.tab ? sender.tab.url : '');
    const trackedSite = await isDomainTracked(domain);
    sendResponse({ isTracked: !!trackedSite, site: trackedSite });
    return true;
  } else if (type === MESSAGE_TYPES.GET_TRACKING_STATUS) {
    const status = {
      isTracking: !!activeSession,
      session: activeSession,
      settings: await getSettings()
    };
    sendResponse(status);
    return true;
  } else if (type === MESSAGE_TYPES.GET_SETTINGS) {
    sendResponse(await getSettings());
    return true;
  } else if (type === MESSAGE_TYPES.SETTINGS_UPDATED) {
    await applyIdleDetectionInterval();
    if (message.settings && message.settings.trackingEnabled === false) {
      await endCurrentSession();
    }
    await broadcastToTabs({ type: MESSAGE_TYPES.SETTINGS_UPDATED, settings: message.settings });
  } else if (type === MESSAGE_TYPES.TRACKED_SITES_UPDATED) {
    if (activeSession) {
      const stillTracked = await isDomainTracked(activeSession.domain);
      if (!stillTracked) {
        await endCurrentSession();
      }
    }
    await broadcastToTabs({ type: MESSAGE_TYPES.TRACKED_SITES_UPDATED });
  } else if (type === MESSAGE_TYPES.CLEAR_ALL_DATA) {
    await endCurrentSession();
    lastActiveTabId = null;
    lastSessionPersistTs = 0;
    await setCurrentSession(null);
  } else if (type === MESSAGE_TYPES.PING) {
    sendResponse({ pong: true });
    return true;
  }
}

async function handleHeartbeat(message, tab) {
  if (!tab || !tab.url) return;
  if (tab.incognito || shouldSkipTabUrl(tab.url)) return;
  const domain = utils.parseDomain(tab.url);
  const settings = await getSettings();
  if (!settings.trackingEnabled) return;
  const trackedSite = await isDomainTracked(domain);
  if (!trackedSite) return;
  if (!activeSession) {
    await startSessionForDomain(domain, tab.url, tab.id);
  }
  if (activeSession) {
    const nextTs = Math.max(activeSession.lastActivityTs || 0, message.timestamp || 0);
    activeSession.lastActivityTs = nextTs;
    await maybePersistActiveSession(false);
  }
}

async function startSessionForDomain(domain, url, tabId) {
  const settings = await getSettings();
  if (!settings.trackingEnabled) return;
  const trackedSite = await isDomainTracked(domain);
  if (!trackedSite) return;
  if (activeSession) {
    await endCurrentSession();
  }
  const now = Date.now();
  activeSession = {
    id: utils.generateUUID(),
    domain: domain,
    url: url,
    startTs: now,
    lastActivityTs: now,
    tabId: tabId,
    trackedSiteId: trackedSite.id
  };
  await maybePersistActiveSession(true);
}

async function endCurrentSession() {
  if (!activeSession) return;
  const now = Date.now();
  const settings = await getSettings();
  const timeSinceActivity = now - (activeSession.lastActivityTs || activeSession.startTs);
  const idleThreshold = settings.idleThresholdSeconds * 1000;
  let durationMs = 0;
  if (activeSession.lastActivityTs) {
    durationMs = activeSession.lastActivityTs - activeSession.startTs;
  }
  const minSessionMs = 1000;
  if (durationMs <= 0) {
    durationMs = minSessionMs;
  } else if (durationMs < minSessionMs) {
    durationMs = minSessionMs;
  }
  if (durationMs > 0) {
    const session = {
      id: activeSession.id,
      domain: activeSession.domain,
      url: activeSession.url,
      startTs: activeSession.startTs,
      endTs: activeSession.startTs + durationMs,
      durationMs: durationMs,
      date: utils.getDateStringFromTs(activeSession.startTs),
      dayOfWeek: utils.getDayOfWeek(activeSession.startTs),
      hourOfDay: utils.getHourOfDay(activeSession.startTs)
    };
    await upsertSession(session);
  }
  activeSession = null;
  lastSessionPersistTs = 0;
  await setCurrentSession(null);
}

async function recoverCrashedSession() {
  try {
    const currentSession = await getCurrentSession();
    if (currentSession && currentSession.startTs && !currentSession.endTs) {
      const settings = await getSettings();
      if (!settings.trackingEnabled) {
        await setCurrentSession(null);
        return;
      }
      const trackedSite = await isDomainTracked(currentSession.domain);
      if (!trackedSite) {
        await setCurrentSession(null);
        return;
      }
      const lastActivity = currentSession.lastActivityTs || currentSession.startTs;
      const idleThreshold = settings.idleThresholdSeconds * 1000;
      const timeSinceActivity = Date.now() - lastActivity;
      if (timeSinceActivity < idleThreshold) {
        activeSession = currentSession;
      } else {
        currentSession.endTs = lastActivity;
        currentSession.durationMs = lastActivity - currentSession.startTs;
        await upsertSession(currentSession);
        await setCurrentSession(null);
      }
    }
  } catch (error) {
    console.error('[Focal] Error:', error);
  }
}

function setupNightlyAlarm() {
  chrome.alarms.get('nightly-rebuild', function(alarm) {
    if (!alarm) {
      const now = new Date();
      const targetTime = new Date(now);
      targetTime.setHours(NIGHTLY_REBUILD_HOUR, 0, 0, 0);
      if (targetTime <= now) {
        targetTime.setDate(targetTime.getDate() + 1);
      }
      const delayInMinutes = (targetTime - now) / 60000;
      chrome.alarms.create('nightly-rebuild', {
        delayInMinutes: delayInMinutes,
        periodInMinutes: 24 * 60
      });
    }
  });
}

chrome.tabs.onActivated.addListener(handleTabActivated);
chrome.tabs.onUpdated.addListener(handleTabUpdated);
chrome.tabs.onRemoved.addListener(handleTabRemoved);
chrome.windows.onFocusChanged.addListener(handleWindowFocusChanged);
chrome.idle.onStateChanged.addListener(handleIdleStateChanged);
chrome.alarms.onAlarm.addListener(handleAlarm);
chrome.runtime.onMessage.addListener(handleMessage);
chrome.runtime.onInstalled.addListener(handleInstalled);

async function initialize() {
  console.log('[Focal] Starting...');
  await recoverCrashedSession();
  await applyIdleDetectionInterval();
  setupNightlyAlarm();
  await rebuildDailyTotals();
  console.log('[Focal] Ready');
}

initialize();
