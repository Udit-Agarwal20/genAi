const SESSIONS_KEY = 'ai-tutor.sessions.v1';
const ACTIVE_SESSION_KEY = 'ai-tutor.activeSessionId.v1';

export function createSessionId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function deriveSessionTitle(messages) {
  const firstUserMsg = messages.find(
    (msg) => msg.sender === 'user' && typeof msg.text === 'string' && msg.text.trim()
  );
  if (!firstUserMsg) return 'Untitled session';
  return firstUserMsg.text.replace(/\s+/g, ' ').trim();
}

export function loadSessions() {
  try {
    const raw = localStorage.getItem(SESSIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item) =>
          item &&
          typeof item.id === 'string' &&
          Array.isArray(item.messages) &&
          item.messages.length > 0
      )
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  } catch {
    return [];
  }
}

export function saveSessions(sessions) {
  try {
    localStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function loadActiveSessionId() {
  try {
    return localStorage.getItem(ACTIVE_SESSION_KEY) || null;
  } catch {
    return null;
  }
}

export function saveActiveSessionId(sessionId) {
  try {
    if (sessionId) {
      localStorage.setItem(ACTIVE_SESSION_KEY, sessionId);
    } else {
      localStorage.removeItem(ACTIVE_SESSION_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function groupSessionsByRecency(sessions) {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const oneDayMs = 24 * 60 * 60 * 1000;
  const startOfYesterday = startOfToday - oneDayMs;
  const startOfLast7Days = startOfToday - 6 * oneDayMs;

  const groups = {
    Today: [],
    Yesterday: [],
    'Previous 7 days': [],
    Older: [],
  };

  for (const session of sessions) {
    const ts = session.updatedAt || 0;
    if (ts >= startOfToday) {
      groups.Today.push(session);
    } else if (ts >= startOfYesterday) {
      groups.Yesterday.push(session);
    } else if (ts >= startOfLast7Days) {
      groups['Previous 7 days'].push(session);
    } else {
      groups.Older.push(session);
    }
  }

  return Object.entries(groups).filter(([, items]) => items.length > 0);
}

