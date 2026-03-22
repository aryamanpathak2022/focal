# Contributing to Focal

Thanks for taking the time to contribute. Focal is a privacy-first, local-only
productivity tracker. Please follow the guidelines below to keep changes easy
to review and safe for users.

## Ways to Contribute

- Bug reports and reproducible steps
- Fixes to tracking, UI, or data integrity
- Documentation improvements
- New features that align with privacy-first goals

## Development Setup

1. Clone the repo and open Chrome at `chrome://extensions/`.
2. Enable **Developer mode**.
3. Click **Load unpacked** and select the `focal` folder.

## Local Testing Checklist

- Add a tracked site in the options page.
- Visit the tracked site and interact (scroll/mouse/keys).
- Confirm the popup shows live totals.
- Open the dashboard and confirm today’s graphs update.
- Switch to an untracked tab to end the session and confirm totals persist.

## Code Style

- Vanilla JavaScript only (no new frameworks).
- Prefer existing patterns in `background/`, `content/`, and `shared/`.
- Keep user data local. No network requests or analytics.
- Avoid top-level redeclarations in shared scripts.

## Pull Requests

Please include:

- A clear summary of the change and why it’s needed
- Testing steps or a short demo checklist
- Screenshots for UI changes

If you add new features, include documentation updates in `README.md`.

## Reporting Security Issues

Please report security issues via GitHub Security Advisories.
Do not open public issues for vulnerabilities.
