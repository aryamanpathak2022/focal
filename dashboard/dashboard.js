/**
 * Focal - Dashboard Script
 * Handles all dashboard visualizations and data processing
 */

// State
let settings = null;
let currentRange = 7;
let sessions = [];
let dailyTotals = {};
let trackedSites = [];
let sortColumn = 'totalMs';
let sortDirection = 'desc';
let activeSession = null;

// DOM Elements
let heatmapGrid, heatmapMonths, heatmapDays;
let barChart, chartTooltip;
let siteTableBody, sessionsBody;
let hourlyGrid, hourlyLabels;

// Initialize
document.addEventListener('DOMContentLoaded', init);

/**
 * Initialize dashboard
 */
async function init() {
  // Get DOM elements
  heatmapGrid = document.getElementById('heatmapGrid');
  heatmapMonths = document.getElementById('heatmapMonths');
  heatmapDays = document.getElementById('heatmapDays');
  barChart = document.getElementById('barChart');
  chartTooltip = document.getElementById('chartTooltip');
  siteTableBody = document.getElementById('siteTableBody');
  sessionsBody = document.getElementById('sessionsBody');
  hourlyGrid = document.getElementById('hourlyGrid');
  hourlyLabels = document.getElementById('hourlyLabels');
  
  // Setup event listeners
  setupEventListeners();
  
  // Load data
  await loadData();
}

/**
 * Setup event listeners
 */
function setupEventListeners() {
  // Date range buttons
  document.querySelectorAll('.range-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.range-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentRange = parseInt(btn.dataset.range);
      loadData();
    });
  });
  
  // Table sorting
  document.querySelectorAll('.data-table th[data-sort]').forEach(th => {
    th.addEventListener('click', () => {
      const column = th.dataset.sort;
      if (sortColumn === column) {
        sortDirection = sortDirection === 'asc' ? 'desc' : 'asc';
      } else {
        sortColumn = column;
        sortDirection = 'desc';
      }
      updateSortIndicators();
      renderSiteTable();
    });
  });
}

/**
 * Load all data
 */
async function loadData() {
  try {
    // Load settings
    settings = await window.FocalStorage.getSettings();
    
    // Load sessions for date range
    const dateRange = utils.getDateRange(currentRange);
    sessions = await window.FocalStorage.getSessions(dateRange);
    
    // Load daily totals
    dailyTotals = await window.FocalStorage.getDailyTotals(currentRange);
    
    // Load tracked sites
    trackedSites = await window.FocalStorage.getTrackedSites();

    const trackingStatus = await chrome.runtime.sendMessage({ type: 'GET_TRACKING_STATUS' });
    activeSession = trackingStatus?.session || null;
    applyActiveSessionToData(activeSession, dateRange);
    
    // Render all visualizations
    renderHeroStats();
    renderHeatmap();
    renderBarChart();
    renderSiteTable();
    renderHourlyHeatmap();
    renderRecentSessions();
    renderStreakAndBadges();
    
  } catch (error) {
    console.error('[Focal Dashboard] Error loading data:', error);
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

function applyActiveSessionToData(session, dateRange) {
  const durationMs = getActiveSessionDurationMs(session);
  if (!durationMs || !session?.domain) return;
  const dateStr = utils.getDateStringFromTs(session.startTs);
  if (dateRange?.from && dateStr < dateRange.from) return;
  if (dateRange?.to && dateStr > dateRange.to) return;

  if (!dailyTotals[dateStr]) {
    dailyTotals[dateStr] = { totalMs: 0, byDomain: {}, sessionCount: 0 };
  }
  if (!dailyTotals[dateStr].byDomain) {
    dailyTotals[dateStr].byDomain = {};
  }
  dailyTotals[dateStr].totalMs += durationMs;
  dailyTotals[dateStr].byDomain[session.domain] = (dailyTotals[dateStr].byDomain[session.domain] || 0) + durationMs;
  dailyTotals[dateStr].sessionCount = (dailyTotals[dateStr].sessionCount || 0) + 1;

  sessions = sessions.concat([
    {
      id: session.id,
      domain: session.domain,
      url: session.url,
      startTs: session.startTs,
      endTs: session.startTs + durationMs,
      durationMs: durationMs,
      date: dateStr,
      dayOfWeek: utils.getDayOfWeek(session.startTs),
      hourOfDay: utils.getHourOfDay(session.startTs),
      _isActive: true
    }
  ]);
}

/**
 * Render hero stats
 */
function renderHeroStats() {
  const dateRange = utils.getDateRange(currentRange);
  
  // Total time
  let totalMs = 0;
  sessions.forEach(s => { totalMs += s.durationMs || 0; });
  document.getElementById('totalTime').textContent = utils.formatTime(totalMs);
  
  // Calculate delta (compare to previous period)
  const prevRange = { from: getPrevDate(dateRange.from, currentRange), to: getPrevDate(dateRange.from, 0) };
  // Note: Simplified - just show total
  
  // Daily average
  const daysWithData = Object.keys(dailyTotals).length || 1;
  const avgMs = totalMs / Math.min(daysWithData, currentRange);
  document.getElementById('dailyAvg').textContent = utils.formatTime(avgMs);
  
  // Longest day
  let longestMs = 0;
  let longestDate = '';
  Object.entries(dailyTotals).forEach(([date, data]) => {
    if (data.totalMs > longestMs) {
      longestMs = data.totalMs;
      longestDate = date;
    }
  });
  document.getElementById('longestDay').textContent = utils.formatTime(longestMs);
  
  if (longestDate) {
    const dayName = new Date(longestDate + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short' });
    document.getElementById('longestDayLabel').textContent = `(${dayName})`;
  }
  
  // Active days
  const activeDays = Object.values(dailyTotals).filter(d => d.totalMs > 0).length;
  document.getElementById('activeDays').textContent = `${activeDays} / ${currentRange}`;
}

/**
 * Render heatmap
 */
function renderHeatmap() {
  const weeks = Math.ceil(currentRange / 7);
  const today = new Date();
  
  // Calculate start date (go back currentRange days)
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - currentRange + 1);
  
  // Adjust to start from Sunday/Monday
  const startDayOfWeek = startDate.getDay();
  startDate.setDate(startDate.getDate() - startDayOfWeek);
  
  // Render months
  heatmapMonths.innerHTML = '';
  let currentMonth = -1;
  const months = [];
  
  for (let i = 0; i <= weeks; i++) {
    const date = new Date(startDate);
    date.setDate(date.getDate() + i * 7);
    const month = date.getMonth();
    
    if (month !== currentMonth) {
      currentMonth = month;
      months.push({
        month: date.toLocaleDateString('en-US', { month: 'short' }),
        week: i
      });
    }
  }
  
  months.forEach(m => {
    const el = document.createElement('span');
    el.className = 'heatmap-month';
    el.textContent = m.month;
    el.style.marginLeft = (m.week * 17) + 'px';
    heatmapMonths.appendChild(el);
  });
  
  // Render day labels
  heatmapDays.innerHTML = '';
  ['Mon', 'Wed', 'Fri'].forEach(day => {
    const el = document.createElement('span');
    el.className = 'heatmap-day-label';
    el.textContent = day;
    heatmapDays.appendChild(el);
  });
  
  // Render grid
  heatmapGrid.innerHTML = '';
  
  const totalDays = weeks * 7;
  let maxMs = 0;
  Object.values(dailyTotals).forEach(d => {
    if (d.totalMs > maxMs) maxMs = d.totalMs;
  });
  
  for (let i = 0; i < totalDays; i++) {
    const date = new Date(startDate);
    date.setDate(date.getDate() + i);
    const dateStr = date.toISOString().split('T')[0];
    const dayData = dailyTotals[dateStr];
    const ms = dayData?.totalMs || 0;
    const level = utils.getHeatmapIntensity(ms, maxMs);
    
    const cell = document.createElement('div');
    cell.className = 'heatmap-cell' + (level > 0 ? ` level-${level}` : '');
    cell.title = `${dateStr}: ${utils.formatTime(ms)}`;
    
    // Skip future dates
    if (date > today) {
      cell.style.opacity = '0.1';
    }
    
    heatmapGrid.appendChild(cell);
  }
}

/**
 * Render bar chart
 */
function renderBarChart() {
  const dateRange = utils.getDateRange(Math.min(currentRange, 14));
  const dates = utils.getDatesInRange(dateRange.from, dateRange.to);
  const goalMs = (settings?.dailyGoalMinutes || 240) * 60 * 1000;
  
  barChart.innerHTML = '';
  
  // Add goal line
  const maxMs = Math.max(
    goalMs,
    ...dates.map(d => dailyTotals[d]?.totalMs || 0)
  );
  
  dates.forEach(date => {
    const data = dailyTotals[date] || { totalMs: 0, byDomain: {} };
    const totalMs = data.totalMs;
    const heightPercent = (totalMs / maxMs) * 100;
    
    const group = document.createElement('div');
    group.className = 'bar-group';
    
    const wrapper = document.createElement('div');
    wrapper.className = 'bar-wrapper';
    
    const bar = document.createElement('div');
    bar.className = 'bar';
    bar.style.height = Math.max(2, heightPercent) + '%';
    
    // Tooltip
    bar.addEventListener('mouseenter', (e) => {
      const rect = bar.getBoundingClientRect();
      const containerRect = barChart.getBoundingClientRect();
      
      let tooltipHtml = `<strong>${utils.formatDate(date)}</strong><br>`;
      tooltipHtml += `Total: ${utils.formatTime(totalMs)}<br>`;
      
      if (data.byDomain) {
        Object.entries(data.byDomain)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 5)
          .forEach(([domain, ms]) => {
            const site = trackedSites.find(s => s.domain === domain);
            const label = site?.label || domain;
            tooltipHtml += `<span style="color: var(--text-muted)">${label}</span>: ${utils.formatTime(ms)}<br>`;
          });
      }
      
      chartTooltip.innerHTML = tooltipHtml;
      chartTooltip.style.display = 'block';
      chartTooltip.style.left = (rect.left - containerRect.left + rect.width / 2) + 'px';
      chartTooltip.style.top = (rect.top - containerRect.top - 10) + 'px';
      chartTooltip.style.transform = 'translate(-50%, -100%)';
    });
    
    bar.addEventListener('mouseleave', () => {
      chartTooltip.style.display = 'none';
    });
    
    wrapper.appendChild(bar);
    
    const label = document.createElement('span');
    label.className = 'bar-label';
    const dayDate = new Date(date + 'T12:00:00');
    label.textContent = dayDate.getDate();
    
    group.appendChild(wrapper);
    group.appendChild(label);
    barChart.appendChild(group);
  });
}

/**
 * Render site breakdown table
 */
function renderSiteTable() {
  // Aggregate by domain
  const domainStats = {};
  
  sessions.forEach(s => {
    if (!domainStats[s.domain]) {
      domainStats[s.domain] = {
        domain: s.domain,
        totalMs: 0,
        sessionCount: 0,
        sessions: []
      };
    }
    domainStats[s.domain].totalMs += s.durationMs || 0;
    domainStats[s.domain].sessionCount++;
    domainStats[s.domain].sessions.push(s);
  });
  
  // Calculate additional stats
  const siteList = Object.values(domainStats).map(stats => {
    const site = trackedSites.find(s => s.domain === stats.domain);
    const daysWithData = new Set(stats.sessions.map(s => s.date)).size || 1;
    
    return {
      domain: stats.domain,
      label: site?.label || stats.domain,
      color: site?.color || '#666',
      totalMs: stats.totalMs,
      dailyAvg: stats.totalMs / Math.min(daysWithData, currentRange),
      sessionCount: stats.sessionCount,
      avgSession: stats.totalMs / stats.sessionCount,
      bestDay: Math.max(...stats.sessions.map(s => s.durationMs || 0)),
      trend: calculateTrend(stats.sessions)
    };
  });
  
  // Sort
  siteList.sort((a, b) => {
    let aVal = a[sortColumn];
    let bVal = b[sortColumn];
    
    if (sortColumn === 'label') {
      aVal = aVal.toLowerCase();
      bVal = bVal.toLowerCase();
      return sortDirection === 'asc' 
        ? aVal.localeCompare(bVal) 
        : bVal.localeCompare(aVal);
    }
    
    return sortDirection === 'asc' ? aVal - bVal : bVal - aVal;
  });
  
  // Render
  siteTableBody.innerHTML = siteList.map(site => `
    <tr>
      <td>
        <span style="color: ${site.color}">●</span>
        ${escapeHtml(site.label)}
      </td>
      <td class="numeric">${utils.formatTime(site.totalMs)}</td>
      <td class="numeric">${utils.formatTime(site.dailyAvg)}</td>
      <td class="numeric">${site.sessionCount}</td>
      <td class="numeric">${utils.formatTime(site.avgSession)}</td>
      <td class="numeric">${utils.formatTime(site.bestDay)}</td>
      <td>
        <svg width="50" height="16" viewBox="0 0 50 16">
          <polyline 
            points="${site.trend.map((v, i) => `${i * 8 + 4},${16 - v * 12}`).join(' ')}"
            fill="none"
            stroke="${site.color}"
            stroke-width="1.5"
          />
        </svg>
      </td>
    </tr>
  `).join('');
}

/**
 * Calculate trend data (last 7 data points)
 */
function calculateTrend(sessionList) {
  const dates = utils.getDatesInRange(
    utils.getDateString(),
    utils.getDateString()
  ).slice(-7);
  
  const dailyMs = {};
  sessionList.forEach(s => {
    if (!dailyMs[s.date]) dailyMs[s.date] = 0;
    dailyMs[s.date] += s.durationMs || 0;
  });
  
  const maxMs = Math.max(...Object.values(dailyMs), 1);
  
  return dates.map(d => dailyMs[d] ? (dailyMs[d] / maxMs) : 0);
}

/**
 * Render hourly heatmap
 */
function renderHourlyHeatmap() {
  // Aggregate by day/hour
  const hourlyData = {};
  const daysOfWeek = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  
  // Initialize
  for (let d = 0; d < 7; d++) {
    hourlyData[d] = {};
    for (let h = 0; h < 24; h++) {
      hourlyData[d][h] = { total: 0, count: 0 };
    }
  }
  
  // Aggregate
  sessions.forEach(s => {
    const day = utils.getDayOfDayOfWeek(s.dayOfWeek);
    const hour = s.hourOfDay;
    if (hourlyData[day] && hourlyData[day][hour] !== undefined) {
      hourlyData[day][hour].total += s.durationMs || 0;
      hourlyData[day][hour].count++;
    }
  });
  
  // Calculate averages and find max
  let maxAvg = 0;
  const avgData = {};
  for (let d = 0; d < 7; d++) {
    avgData[d] = {};
    for (let h = 0; h < 24; h++) {
      const avg = hourlyData[d][h].count > 0 
        ? hourlyData[d][h].total / hourlyData[d][h].count 
        : 0;
      avgData[d][h] = avg;
      if (avg > maxAvg) maxAvg = avg;
    }
  }
  
  // Render labels
  hourlyLabels.innerHTML = '';
  ['Mon', 'Wed', 'Fri'].forEach(day => {
    const el = document.createElement('span');
    el.className = 'hourly-label';
    el.textContent = day;
    hourlyLabels.appendChild(el);
  });
  
  // Render grid
  hourlyGrid.innerHTML = '';
  
  for (let d = 1; d <= 5; d++) { // Mon-Fri
    const row = document.createElement('div');
    row.className = 'hourly-row';
    
    for (let h = 0; h < 24; h++) {
      const cell = document.createElement('div');
      cell.className = 'hourly-cell';
      
      const level = utils.getHeatmapIntensity(avgData[d][h], maxAvg);
      if (level > 0) {
        cell.classList.add(`level-${level}`);
      }
      
      const dayName = daysOfWeek[d];
      const hourLabel = utils.formatHour(h);
      cell.title = `${dayName} ${hourLabel}: ${utils.formatTime(avgData[d][h])} avg`;
      
      row.appendChild(cell);
    }
    
    hourlyGrid.appendChild(row);
  }
}

/**
 * Convert day of week (0=Sun) to our display (0=Mon)
 */
function getDayOfDayOfWeek(dayOfWeek) {
  return dayOfWeek === 0 ? 6 : dayOfWeek - 1;
}

/**
 * Render recent sessions
 */
function renderRecentSessions() {
  const recentSessions = sessions
    .sort((a, b) => b.startTs - a.startTs)
    .slice(0, 20);
  
  if (recentSessions.length === 0) {
    sessionsBody.innerHTML = `
      <tr>
        <td colspan="4" style="text-align: center; color: var(--text-muted);">
          No sessions recorded yet
        </td>
      </tr>
    `;
    return;
  }
  
  sessionsBody.innerHTML = recentSessions.map(s => {
    const date = new Date(s.startTs);
    const dateStr = date.toLocaleDateString('en-US', { 
      month: 'short', 
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
    
    const site = trackedSites.find(site => site.domain === s.domain);
    const label = site?.label || s.domain;
    
    return `
      <tr>
        <td>${dateStr}</td>
        <td>${escapeHtml(label)}</td>
        <td>${utils.formatTime(s.durationMs)}</td>
        <td title="${escapeHtml(s.url)}">${escapeHtml(truncateUrl(s.url))}</td>
      </tr>
    `;
  }).join('');
}

/**
 * Render streak and badges
 */
async function renderStreakAndBadges() {
  const goalMs = (settings?.dailyGoalMinutes || 240) * 60 * 1000;
  
  // Calculate current streak
  let currentStreak = 0;
  let checkDate = new Date();
  
  while (true) {
    const dateStr = checkDate.toISOString().split('T')[0];
    const dayData = dailyTotals[dateStr];
    
    if (dayData && dayData.totalMs >= goalMs * 0.5) {
      currentStreak++;
      checkDate.setDate(checkDate.getDate() - 1);
    } else {
      break;
    }
  }
  
  // Calculate longest streak (simplified)
  let longestStreak = currentStreak;
  let tempStreak = 0;
  const allDates = Object.keys(dailyTotals).sort();
  
  allDates.forEach(dateStr => {
    const dayData = dailyTotals[dateStr];
    if (dayData.totalMs >= goalMs * 0.5) {
      tempStreak++;
      if (tempStreak > longestStreak) longestStreak = tempStreak;
    } else {
      tempStreak = 0;
    }
  });
  
  document.getElementById('currentStreak').textContent = currentStreak;
  document.getElementById('longestStreak').textContent = longestStreak;
  
  // Calculate badges
  const badges = [];
  
  // Total hours
  let totalMs = 0;
  sessions.forEach(s => { totalMs += s.durationMs || 0; });
  const totalHours = totalMs / (1000 * 60 * 60);
  
  if (totalHours >= 100) badges.push({ label: '100H TOTAL', earned: true });
  if (totalHours >= 50) badges.push({ label: '50H TOTAL', earned: true });
  if (totalHours >= 10) badges.push({ label: '10H TOTAL', earned: true });
  
  // Streaks
  if (currentStreak >= 7) badges.push({ label: '7 DAY STREAK', earned: true });
  if (currentStreak >= 3) badges.push({ label: '3 DAY STREAK', earned: true });
  
  // Milestones
  const maxDayMs = Math.max(...Object.values(dailyTotals).map(d => d.totalMs), 0);
  const maxDayHours = maxDayMs / (1000 * 60 * 60);
  if (maxDayHours >= 5) badges.push({ label: '5H IN A DAY', earned: true });
  if (maxDayHours >= 8) badges.push({ label: '8H IN A DAY', earned: true });
  
  // Render badges
  const container = document.getElementById('badgesContainer');
  container.innerHTML = badges.map(b => 
    `<span class="badge ${b.earned ? 'earned' : ''}">${b.label}</span>`
  ).join('');
}

/**
 * Update sort indicators in table headers
 */
function updateSortIndicators() {
  document.querySelectorAll('.data-table th[data-sort]').forEach(th => {
    th.classList.remove('sorted-asc', 'sorted-desc');
    if (th.dataset.sort === sortColumn) {
      th.classList.add(`sorted-${sortDirection}`);
    }
  });
}

/**
 * Get previous date
 */
function getPrevDate(dateStr, daysBack) {
  const date = new Date(dateStr + 'T12:00:00');
  date.setDate(date.getDate() - daysBack);
  return date.toISOString().split('T')[0];
}

/**
 * Escape HTML
 */
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

/**
 * Truncate URL for display
 */
function truncateUrl(url) {
  try {
    const urlObj = new URL(url);
    let display = urlObj.hostname + urlObj.pathname;
    if (display.length > 40) {
      display = display.substring(0, 37) + '...';
    }
    return display;
  } catch {
    return url.substring(0, 40);
  }
}
