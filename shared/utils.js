var utils = {
  generateUUID() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
      const r = Math.random() * 16 | 0;
      const v = c === 'x' ? r : (r & 0x3 | 0x8);
      return v.toString(16);
    });
  },

  formatTime(ms) {
    if (!ms || ms <= 0) return '0m';
    const totalSeconds = Math.floor(ms / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
    return `${minutes}m`;
  },

  formatTimeCompact(ms) {
    return this.formatTime(ms);
  },

  parseDomain(url) {
    try {
      const urlObj = new URL(url);
      let domain = urlObj.hostname.toLowerCase();
      if (domain.startsWith('www.')) domain = domain.substring(4);
      return domain;
    } catch (e) {
      return null;
    }
  },

  domainsMatch(domain, trackedDomain, matchSubdomains = true) {
    if (!domain || !trackedDomain) return false;
    const nc = domain.toLowerCase().replace(/^www\./, '');
    const nt = trackedDomain.toLowerCase().replace(/^www\./, '');
    if (nc === nt) return true;
    if (matchSubdomains) return nc.endsWith('.' + nt) || nc === nt;
    return false;
  },

  getDateString() {
    return new Date().toISOString().split('T')[0];
  },

  getDateStringFromTs(timestamp) {
    return new Date(timestamp).toISOString().split('T')[0];
  },

  getDayOfWeek(timestamp) {
    return new Date(timestamp).getDay();
  },

  getHourOfDay(timestamp) {
    return new Date(timestamp).getHours();
  },

  getStartOfDay(dateString) {
    return new Date(dateString + 'T00:00:00');
  },

  getEndOfDay(dateString) {
    return new Date(dateString + 'T23:59:59.999');
  },

  getDateRange(days) {
    const to = new Date();
    const from = new Date();
    from.setDate(from.getDate() - days + 1);
    return { from: from.toISOString().split('T')[0], to: to.toISOString().split('T')[0] };
  },

  getDatesInRange(fromDate, toDate) {
    const dates = [];
    const current = new Date(fromDate);
    const end = new Date(toDate);
    while (current <= end) {
      dates.push(current.toISOString().split('T')[0]);
      current.setDate(current.getDate() + 1);
    }
    return dates;
  },

  getWeekNumber(date) {
    const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    const dayNum = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    return Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
  },

  getMondayOfWeek(date) {
    const d = new Date(date);
    const day = d.getDay();
    const diff = d.getDate() - day + (day === 0 ? -6 : 1);
    return new Date(d.setDate(diff));
  },

  formatDate(dateString, options = { month: 'short', day: 'numeric' }) {
    return new Intl.DateTimeFormat('en-US', options).format(new Date(dateString + 'T12:00:00'));
  },

  formatHour(hour) {
    if (hour === 0) return '12 AM';
    if (hour < 12) return `${hour} AM`;
    if (hour === 12) return '12 PM';
    return `${hour - 12} PM`;
  },

  debounce(func, wait) {
    let timeout;
    return (...args) => {
      clearTimeout(timeout);
      timeout = setTimeout(() => func(...args), wait);
    };
  },

  throttle(func, limit) {
    let inThrottle = false;
    return (...args) => {
      if (!inThrottle) {
        func(...args);
        inThrottle = true;
        setTimeout(() => inThrottle = false, limit);
      }
    };
  },

  calculatePercentage(value, total) {
    if (!total || total === 0) return 0;
    return Math.min(100, Math.round((value / total) * 100));
  },

  getHeatmapIntensity(value, max) {
    if (!value || value <= 0 || !max || max <= 0) return 0;
    const ratio = value / max;
    if (ratio >= 1) return 4;
    if (ratio >= 0.75) return 3;
    if (ratio >= 0.5) return 2;
    if (ratio >= 0.25) return 1;
    return 0;
  }
};

if (typeof window !== 'undefined') window.utils = utils;
