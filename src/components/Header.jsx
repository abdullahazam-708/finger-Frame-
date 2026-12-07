"use client";

export default function Header({
  appStatus,
  helpOpen,
  settingsOpen,
  onOpenHelp,
  onOpenSettings,
}) {
  return (
    <header className="app-header">
      <div className="brand">
        <img
          src="/icons/logo.svg"
          alt="Finger Frame Logo"
          className="brand-logo"
          width={38}
          height={38}
        />
        <div className="brand-text">
          <h1 className="brand-title">Finger Frame</h1>
          <p className="brand-subtitle">AR Gesture Frame &amp; Effects Studio</p>
        </div>
      </div>

      <div className="header-actions">
        <div
          id="appStatusBadge"
          className={`status-pill status-pill--${appStatus.state}`}
          role="status"
          aria-live="polite"
        >
          <span className="status-dot" aria-hidden="true" />
          <span id="appStatusText">{appStatus.text}</span>
        </div>

        <button
          id="helpBtn"
          className="btn btn-icon-label"
          type="button"
          aria-haspopup="dialog"
          aria-controls="helpModal"
          aria-expanded={helpOpen}
          onClick={onOpenHelp}
        >
          <svg
            className="icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="10" />
            <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
            <line x1="12" y1="17" x2="12.01" y2="17" />
          </svg>
          <span>Guide</span>
        </button>

        <button
          id="settingsBtn"
          className="btn btn-icon-label"
          type="button"
          aria-haspopup="dialog"
          aria-controls="settingsModal"
          aria-expanded={settingsOpen}
          onClick={onOpenSettings}
        >
          <svg
            className="icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.09a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.09a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
          </svg>
          <span>Settings</span>
        </button>
      </div>
    </header>
  );
}
