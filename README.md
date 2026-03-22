# Focal — Productivity Time Tracker

A production-ready Chrome/Chromium browser extension that tracks active time spent on user-defined websites and visualizes productivity patterns.

![Focal](assets/icons/icon.svg)

## Philosophy

**Time only counts when you're actually working** — not when a tab is open and forgotten. Focal uses intelligent activity detection to ensure only genuine work time is tracked.

## Features

### Core Tracking
- **Active Time Tracking**: Only counts time when you're actively engaged with a site
- **Activity Detection**: Monitors mouse movements, keyboard input, scrolling, and video playback
- **Idle Detection**: Automatically pauses tracking after periods of inactivity
- **Multi-Tab Support**: Handles tab switching, window focus changes, and browser restarts
- **Subdomain Matching**: Optionally track all subdomains of monitored sites

### Visualizations (Dashboard)
- **GitHub-Style Heatmap**: 52-week activity calendar with color intensity
- **Daily Bar Chart**: Stacked bars showing time breakdown by site
- **Hourly Heatmap**: 7×24 grid showing when you're most productive
- **Site Breakdown Table**: Detailed statistics per site with sortable columns
- **Session Timeline**: Chronological list of recent sessions

### Streaks & Milestones
- Day streak tracking (hit 50%+ of daily goal)
- Earn badges: 10H/50H/100H total, 3-day/7-day streaks, 5H/8H in a day

### Data Management
- Export data as JSON
- Import data from JSON files
- Manual rebuild of daily totals
- Data retention: 365 days

## Installation

### Load as Unpacked Extension

1. Open Chrome and navigate to `chrome://extensions/`
2. Enable **Developer mode** (toggle in top right)
3. Click **Load unpacked**
4. Select the `focal` folder

### First Setup

1. After installation, click the Focal icon in your toolbar
2. Click the **settings gear** to open the options page
3. Add your first tracked site (e.g., `github.com`)
4. Start browsing — Focal will automatically track your active time

## Project Structure

```
focal/
├── manifest.json              # MV3 manifest
├── background/
│   └── service-worker.js      # Core tracking engine
├── content/
│   └── activity-detector.js   # In-page activity detection
├── popup/
│   ├── popup.html
│   ├── popup.css
│   └── popup.js
├── dashboard/
│   ├── dashboard.html
│   ├── dashboard.css
│   └── dashboard.js
├── options/
│   ├── options.html
│   ├── options.css
│   └── options.js
├── shared/
│   ├── storage.js             # chrome.storage abstraction
│   ├── utils.js               # Time formatting, date helpers
│   └── constants.js           # App-wide constants
└── assets/
    └── icons/                 # Extension icons
```

## How Tracking Works

### Activity Detection

The content script (`activity/activity-detector.js`) runs on all pages and detects:

- Mouse movement (throttled to every 5 seconds)
- Keyboard input
- Click events
- Scrolling
- Page visibility changes
- Video/audio playback (optional)

### Session Management

The background service worker (`background/service-worker.js`) manages sessions:

1. **Session Start**: When you navigate to a tracked domain
2. **Heartbeat**: Content script sends activity signals every 10 seconds
3. **Idle Detection**: If no heartbeat for the idle threshold (default 60s), session pauses
4. **Session End**: When tab closes, browser loses focus, or you navigate away

### Edge Cases Handled

- **Tab switching**: Debounced to prevent orphaned sessions
- **Browser restart**: Recovers crashed sessions on startup
- **Incognito**: Respects browser privacy settings
- **Multiple windows**: Only tracks the focused window

## Data Schema

### Settings
```json
{
  "idleThresholdSeconds": 60,
  "trackingEnabled": true,
  "dailyGoalMinutes": 240,
  "matchSubdomains": true,
  "trackMediaActivity": false
}
```

### Session
```json
{
  "id": "uuid-v4",
  "domain": "github.com",
  "url": "https://github.com/user/repo",
  "startTs": 1700000000000,
  "endTs": 1700003600000,
  "durationMs": 3600000,
  "date": "2024-11-14",
  "dayOfWeek": 3,
  "hourOfDay": 14
}
```

### Daily Total
```json
{
  "2024-11-14": {
    "totalMs": 14400000,
    "byDomain": {
      "github.com": 7200000,
      "docs.python.org": 7200000
    },
    "sessionCount": 12
  }
}
```

## UI Design

### Aesthetic
- **Sleek editorial dark** — premium developer tool meets Moleskine
- Monochromatic base with single accent color (#4A90D9 slate blue)
- Tight grid layouts, tabular data displays
- Typography: IBM Plex Mono for data, DM Sans for UI labels

### Color Palette
| Role | Color |
|------|-------|
| Background | #0D0D0D |
| Surface | #161616 |
| Border | #2A2A2A |
| Text Primary | #F5F5F5 |
| Text Secondary | #A0A0A0 |
| Accent | #4A90D9 |

## Technology

- **Manifest V3**: Modern Chrome extension API
- **Vanilla JavaScript**: No frameworks, lightweight and fast
- **Local Storage**: All data stays on your machine
- **No External Dependencies**: Everything runs offline

## Privacy

- **100% Local**: No data leaves your browser
- **No Analytics**: No tracking or telemetry
- **No Network Requests**: Completely offline operation
- **Incognito Respect**: Doesn't track incognito windows by default

## Browser Support

- Chrome 88+ (MV3 required)
- Chromium-based browsers (Edge, Brave, etc.)

## Contributing

Contributions are welcome. Please read `CONTRIBUTING.md` and follow the PR
template when submitting changes.

## Code of Conduct

This project follows the Contributor Covenant. See `CODE_OF_CONDUCT.md`.

## Security

Please report security issues via GitHub Security Advisories. See `SECURITY.md`.

## License

MIT License — Use freely, modify as needed.

---

Built with focus on actual productivity, not vanity metrics.
