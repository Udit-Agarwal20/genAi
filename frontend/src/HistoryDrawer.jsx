import { useEffect, useRef, useState } from 'react';
import { groupSessionsByRecency } from './historyStorage.js';

export default function HistoryDrawer({
  isOpen,
  isMobileLayout,
  sessions,
  activeSessionId,
  onSelectSession,
  onNewSession,
  onDeleteSession,
  onClearAll,
  onClose,
}) {
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const closeBtnRef = useRef(null);

  useEffect(() => {
    if (isOpen && isMobileLayout) {
      closeBtnRef.current?.focus();
    }
  }, [isOpen, isMobileLayout]);

  const handleClose = () => {
    setConfirmClearAll(false);
    onClose();
  };

  useEffect(() => {
    if (!isOpen || !isMobileLayout) return undefined;

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setConfirmClearAll(false);
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isMobileLayout, onClose]);

  const grouped = groupSessionsByRecency(sessions);

  return (
    <>
      {isOpen && isMobileLayout && (
        <div
          className="history-backdrop"
          aria-hidden="true"
          onClick={handleClose}
        />
      )}

      <aside
        id="chat-history-panel"
        className={`history-panel ${isOpen ? 'is-open' : ''}`}
        role={isMobileLayout && isOpen ? 'dialog' : undefined}
        aria-modal={isMobileLayout && isOpen ? 'true' : undefined}
        aria-label="Chat history"
        hidden={!isOpen}
      >
        <div className="history-header">
          <h2 className="history-title">History</h2>
          <div className="history-header-actions">
            <button
              type="button"
              className="history-icon-btn"
              onClick={() => {
                setConfirmClearAll(false);
                onNewSession();
              }}
              aria-label="Start new session"
            >
              + New
            </button>
            <button
              ref={closeBtnRef}
              type="button"
              className="history-close-btn"
              onClick={handleClose}
              aria-label="Close history"
            >
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="icon-sm">
                <path
                  d="M5.5 5.5l9 9m0-9l-9 9"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </div>
        </div>

        <div className="history-body">
          {sessions.length === 0 ? (
            <p className="history-empty">
              Your past study sessions will appear here automatically.
            </p>
          ) : (
            <div className="history-groups">
              {grouped.map(([groupLabel, items]) => (
                <section key={groupLabel} className="history-group" aria-label={groupLabel}>
                  <h3 className="history-group-label">{groupLabel}</h3>
                  <ul className="history-list">
                    {items.map((session) => {
                      const isActive = session.id === activeSessionId;
                      return (
                        <li key={session.id} className="history-row">
                          <button
                            type="button"
                            className={`history-item-btn ${isActive ? 'is-active' : ''}`}
                            aria-current={isActive ? 'true' : undefined}
                            onClick={() => {
                              setConfirmClearAll(false);
                              onSelectSession(session.id);
                            }}
                          >
                            <span className="history-item-title">{session.title}</span>
                          </button>
                          <button
                            type="button"
                            className="history-delete-btn"
                            aria-label={`Delete "${session.title}"`}
                            onClick={() => onDeleteSession(session.id)}
                          >
                            <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="icon-xs">
                              <path
                                d="M4.5 4.5l7 7m0-7l-7 7"
                                stroke="currentColor"
                                strokeWidth="1.5"
                                strokeLinecap="round"
                              />
                            </svg>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </div>

        {sessions.length > 0 && (
          <div className="history-footer">
            {confirmClearAll ? (
              <div className="history-confirm-row">
                <span className="history-confirm-label">Clear all history?</span>
                <div className="history-confirm-actions">
                  <button
                    type="button"
                    className="history-confirm-btn danger"
                    onClick={() => {
                      setConfirmClearAll(false);
                      onClearAll();
                    }}
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    className="history-confirm-btn"
                    onClick={() => setConfirmClearAll(false)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                className="history-clear-all-btn"
                onClick={() => setConfirmClearAll(true)}
              >
                Clear history
              </button>
            )}
          </div>
        )}
      </aside>
    </>
  );
}

