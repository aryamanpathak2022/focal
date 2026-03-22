/**
 * Focal - Activity Detector
 * In-page activity detection - runs on all pages
 */

(function() {
  'use strict';
  
  // Prevent multiple injections
  if (window.__focalActivityDetectorLoaded) return;
  window.__focalActivityDetectorLoaded = true;
  
  // Configuration
  const HEARTBEAT_INTERVAL_MS = 10000; // 10 seconds
  const THROTTLE_MS = 5000; // 5 seconds for mousemove
  const IDLE_THRESHOLD_MS = 60000; // 60 seconds (synced with background)
  
  // State
  let lastActivityTime = Date.now();
  let heartbeatTimer = null;
  let isPageVisible = true;
  let isTrackedDomain = false;
  let trackingEnabled = true;
  let trackMediaActivity = false;
  let idleThresholdMs = IDLE_THRESHOLD_MS;
  
  // Throttled functions
  let mouseMoveThrottled = false;
  let scrollThrottled = false;
  
  /**
   * Initialize the activity detector
   */
  async function init() {
    await loadSettings();
    await checkIfTrackedDomain();

    // Setup event listeners
    setupEventListeners();
    
    if (isTrackedDomain && trackingEnabled) {
      startHeartbeat();
    }
  }

  async function loadSettings() {
    try {
      const settings = await chrome.runtime.sendMessage({ type: 'GET_SETTINGS' });
      applySettings(settings);
    } catch (error) {
      applySettings(null);
    }
  }

  function applySettings(settings) {
    const safeSettings = settings || {};
    trackingEnabled = safeSettings.trackingEnabled !== false;
    trackMediaActivity = !!safeSettings.trackMediaActivity;
    const idleSeconds = safeSettings.idleThresholdSeconds || 60;
    idleThresholdMs = Math.max(15000, idleSeconds * 1000);

    if (!trackingEnabled && heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    if (trackingEnabled && isTrackedDomain && !heartbeatTimer) {
      startHeartbeat();
    }
  }
  
  /**
   * Check if the current domain is tracked
   */
  async function checkIfTrackedDomain() {
    try {
      const response = await chrome.runtime.sendMessage({
        type: 'IS_TRACKED_DOMAIN'
      });
      
      isTrackedDomain = response && response.isTracked;
      if (!isTrackedDomain && heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
    } catch (error) {
      console.error('[Focal] Error checking tracked domain:', error);
      isTrackedDomain = false;
    }
  }
  
  /**
   * Setup all event listeners
   */
  function setupEventListeners() {
    // Mouse movement (throttled)
    document.addEventListener('mousemove', handleMouseMove, { passive: true });
    
    // Keyboard activity
    document.addEventListener('keydown', handleKeyDown, { passive: true });
    
    // Click
    document.addEventListener('click', handleClick, { passive: true });
    
    // Scroll (throttled)
    document.addEventListener('scroll', handleScroll, { passive: true });
    
    // Page visibility
    document.addEventListener('visibilitychange', handleVisibilityChange);
    
    // Video activity (for sites with videos)
    document.addEventListener('timeupdate', handleVideoActivity, { passive: true, capture: true });
    
    // Form activity
    document.addEventListener('input', handleInput, { passive: true });
    
    // Cleanup on page unload
    window.addEventListener('beforeunload', cleanup);

    chrome.runtime.onMessage.addListener((message) => {
      if (message.type === 'SETTINGS_UPDATED') {
        applySettings(message.settings);
      }
      if (message.type === 'TRACKED_SITES_UPDATED') {
        checkIfTrackedDomain().then(() => {
          if (isTrackedDomain && !heartbeatTimer) {
            startHeartbeat();
          }
        });
      }
    });
  }
  
  /**
   * Handle mouse movement
   */
  function handleMouseMove(event) {
    if (mouseMoveThrottled) return;
    
    recordActivity();
    mouseMoveThrottled = true;
    setTimeout(() => { mouseMoveThrottled = false; }, THROTTLE_MS);
  }
  
  /**
   * Handle keyboard activity
   */
  function handleKeyDown(event) {
    // Ignore modifier keys alone
    if (['Control', 'Alt', 'Shift', 'Meta', 'CapsLock', 'Tab', 'Escape'].includes(event.key)) {
      return;
    }
    recordActivity();
  }
  
  /**
   * Handle click
   */
  function handleClick(event) {
    recordActivity();
  }
  
  /**
   * Handle scroll
   */
  function handleScroll(event) {
    if (scrollThrottled) return;
    
    recordActivity();
    scrollThrottled = true;
    setTimeout(() => { scrollThrottled = false; }, THROTTLE_MS);
  }
  
  /**
   * Handle page visibility change
   */
  function handleVisibilityChange() {
    isPageVisible = document.visibilityState === 'visible';
    
    if (isPageVisible) {
      // User returned to tab, check if activity happens within 5 seconds
      setTimeout(() => {
        if (isPageVisible && (Date.now() - lastActivityTime) < 5000) {
          recordActivity();
        }
      }, 100);
    }
  }
  
  /**
   * Handle video activity (timeupdate event)
   */
  function handleVideoActivity(event) {
    if (!trackMediaActivity) return;
    const target = event.target;
    if (target && (target.tagName === 'VIDEO' || target.tagName === 'AUDIO')) {
      // Video is playing
      if (!target.paused && !target.ended) {
        recordActivity();
      }
    }
  }
  
  /**
   * Handle form input
   */
  function handleInput(event) {
    recordActivity();
  }
  
  /**
   * Record activity timestamp
   */
  function recordActivity() {
    lastActivityTime = Date.now();
  }
  
  /**
   * Start the heartbeat timer
   */
  function startHeartbeat() {
    if (heartbeatTimer) return;
    heartbeatTimer = setInterval(sendHeartbeat, HEARTBEAT_INTERVAL_MS);
    
    // Send initial heartbeat
    sendHeartbeat();
  }
  
  /**
   * Send heartbeat to background
   */
  async function sendHeartbeat() {
    if (!trackingEnabled) return;
    if (!isTrackedDomain) return;
    // Only send if page is visible
    if (!isPageVisible) return;
    
    // Check if active within threshold
    const timeSinceActivity = Date.now() - lastActivityTime;
    if (timeSinceActivity > idleThresholdMs) {
      // User has been idle too long
      return;
    }
    
    try {
      await chrome.runtime.sendMessage({
        type: 'ACTIVITY_HEARTBEAT',
        timestamp: lastActivityTime
      });
    } catch (error) {
      // Extension context invalidated, stop sending
      cleanup();
    }
  }
  
  /**
   * Cleanup - remove listeners and timers
   */
  function cleanup() {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    
    document.removeEventListener('mousemove', handleMouseMove);
    document.removeEventListener('keydown', handleKeyDown);
    document.removeEventListener('click', handleClick);
    document.removeEventListener('scroll', handleScroll);
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    document.removeEventListener('timeupdate', handleVideoActivity, true);
    document.removeEventListener('input', handleInput);
    window.removeEventListener('beforeunload', cleanup);
  }
  
  // Initialize when DOM is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
