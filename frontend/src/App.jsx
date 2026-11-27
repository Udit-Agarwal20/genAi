import { useCallback, useEffect, useRef, useState } from 'react';
import EvaluationModal from './EvaluationModal.jsx';
import HistoryDrawer from './HistoryDrawer.jsx';
import MessageContent from './MessageContent.jsx';
import {
  createSessionId,
  deriveSessionTitle,
  loadActiveSessionId,
  loadSessions,
  saveActiveSessionId,
  saveSessions,
} from './historyStorage.js';

const API_BASE = 'http://127.0.0.1:8000';

const DOCUMENT_STARTERS = [
  'Summarize the key ideas in this document',
  'Explain the main concepts in simple terms',
  'What examples or details are highlighted in this PDF?',
  'Create 5 short review questions based on this document',
];

function CopyButton({ text }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <button
      type="button"
      className="message-action-btn"
      onClick={handleCopy}
      aria-label={copied ? 'Response copied' : 'Copy response'}
    >
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
}

function SourcesDisclosure({ sources }) {
  if (!sources || sources.length === 0) return null;

  const uniquePages = [...new Set(sources.map((src) => src.page))].sort((a, b) => a - b);
  const pageSummary =
    uniquePages.length === 1
      ? `Page ${uniquePages[0]}`
      : `Pages ${uniquePages.join(', ')}`;

  return (
    <details className="sources-disclosure">
      <summary className="sources-summary">
        <span>Sources &middot; {pageSummary}</span>
      </summary>
      <div className="sources-content">
        <ul className="sources-list">
          {sources.map((src, index) => (
            <li key={src.id || `${src.page}-${index}`} className="source-item">
              <div className="source-meta">
                <span className="source-page">Page {src.page}</span>
              </div>
              <p className="source-excerpt">{src.excerpt}</p>
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}

function getInitialState() {
  const storedSessions = loadSessions();
  const storedActiveId = loadActiveSessionId();
  const matched = storedSessions.find((s) => s.id === storedActiveId);

  if (matched) {
    return {
      sessions: storedSessions,
      activeSessionId: matched.id,
      messages: matched.messages,
    };
  }

  return {
    sessions: storedSessions,
    activeSessionId: createSessionId(),
    messages: [],
  };
}

export default function App() {
  const [initialState] = useState(getInitialState);
  const [sessions, setSessions] = useState(initialState.sessions);
  const [activeSessionId, setActiveSessionId] = useState(initialState.activeSessionId);
  const [messages, setMessages] = useState(initialState.messages);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const [documentInfo, setDocumentInfo] = useState(null);
  const [hasSamplePdf, setHasSamplePdf] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [docError, setDocError] = useState('');
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [isEvalOpen, setIsEvalOpen] = useState(false);
  const [isMobileLayout, setIsMobileLayout] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 899px)').matches : false
  );

  const formRef = useRef(null);
  const inputRef = useRef(null);
  const fileInputRef = useRef(null);
  const historyBtnRef = useRef(null);
  const workspaceRef = useRef(null);
  const messagesEndRef = useRef(null);
  const abortControllerRef = useRef(null);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 899px)');
    const handleChange = (e) => setIsMobileLayout(e.matches);
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  useEffect(() => {
    saveSessions(sessions);
  }, [sessions]);

  useEffect(() => {
    saveActiveSessionId(activeSessionId);
  }, [activeSessionId]);

  useEffect(() => {
    if (workspaceRef.current) {
      workspaceRef.current.inert = isHistoryOpen && isMobileLayout;
    }
  }, [isHistoryOpen, isMobileLayout]);

  useEffect(() => {
    let cancelled = false;
    fetch(`${API_BASE}/documents`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data) {
          setDocumentInfo(data.document || null);
          setHasSamplePdf(Boolean(data.has_sample_pdf));
        }
      })
      .catch(() => {
        // Backend may still be starting; errors surface on action
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (messages.length === 0 && !isLoading) return;
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    messagesEndRef.current?.scrollIntoView({
      behavior: prefersReducedMotion ? 'auto' : 'smooth',
      block: 'end',
    });
  }, [messages, isLoading]);

  const upsertSession = useCallback((sessionId, sessionMessages) => {
    const persistedMessages = sessionMessages
      .filter((msg) => !msg.isError)
      .map(({ id, sender, text, sources }) => ({
        id,
        sender,
        text,
        ...(sources && sources.length > 0 ? { sources } : {}),
      }));

    if (persistedMessages.length === 0) return;

    setSessions((prev) => {
      const updatedSession = {
        id: sessionId,
        title: deriveSessionTitle(persistedMessages),
        updatedAt: Date.now(),
        messages: persistedMessages,
      };
      const remaining = prev.filter((item) => item.id !== sessionId);
      return [updatedSession, ...remaining];
    });
  }, []);

  const abortInFlight = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsLoading(false);
  };

  const handleUploadFile = async (file) => {
    if (!file || isUploading) return;
    setDocError('');

    if (!file.name.toLowerCase().endsWith('.pdf')) {
      setDocError('Please select a PDF file (.pdf).');
      return;
    }

    const formData = new FormData();
    formData.append('file', file);
    setIsUploading(true);

    try {
      const response = await fetch(`${API_BASE}/documents/upload`, {
        method: 'POST',
        body: formData,
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.detail || 'Could not index the selected PDF.');
      }
      setDocumentInfo(data.document || null);
      inputRef.current?.focus();
    } catch (error) {
      const message =
        error.message === 'Failed to fetch'
          ? 'Could not connect to the backend on port 8000.'
          : error.message;
      setDocError(message);
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleIndexSample = async () => {
    if (isUploading) return;
    setDocError('');
    setIsUploading(true);

    try {
      const response = await fetch(`${API_BASE}/documents/index-sample`, {
        method: 'POST',
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.detail || 'Could not index sample.pdf.');
      }
      setDocumentInfo(data.document || null);
      inputRef.current?.focus();
    } catch (error) {
      setDocError(error.message);
    } finally {
      setIsUploading(false);
    }
  };

  const handleRemoveDocument = async () => {
    if (isUploading) return;
    setDocError('');
    setIsUploading(true);

    try {
      const response = await fetch(`${API_BASE}/documents`, {
        method: 'DELETE',
      });
      if (!response.ok) {
        throw new Error('Could not remove the active document.');
      }
      const data = await response.json();
      setDocumentInfo(data.document || null);
      setHasSamplePdf(Boolean(data.has_sample_pdf));
    } catch (error) {
      setDocError(error.message);
    } finally {
      setIsUploading(false);
    }
  };

  const sendMessage = async (
    rawText,
    baseMessages = messages,
    targetSessionId = activeSessionId
  ) => {
    const trimmed = rawText.trim();
    if (!trimmed || isLoading || isUploading) return;

    const history = baseMessages
      .filter((msg) => !msg.isError)
      .map(({ sender, text }) => ({ sender, text }));

    const userMessage = { id: createSessionId(), sender: 'user', text: trimmed };
    const nextMessages = [...baseMessages, userMessage];

    setMessages(nextMessages);
    upsertSession(targetSessionId, nextMessages);
    setInput('');
    setIsLoading(true);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const response = await fetch(`${API_BASE}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: trimmed, history }),
        signal: controller.signal,
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.detail || 'Something went wrong on the server.');
      }

      if (data.document) {
        setDocumentInfo(data.document);
      }

      const aiMessage = {
        id: createSessionId(),
        sender: 'ai',
        text: data.reply,
        sources: Array.isArray(data.sources) ? data.sources : [],
      };
      const completedMessages = [...nextMessages, aiMessage];
      setMessages(completedMessages);
      upsertSession(targetSessionId, completedMessages);
    } catch (error) {
      if (error.name === 'AbortError') {
        return;
      }

      const errorText =
        error.message === 'Failed to fetch'
          ? 'Could not connect to the backend. Make sure the FastAPI server is running on port 8000.'
          : error.message;

      const errorMessage = {
        id: createSessionId(),
        sender: 'ai',
        text: errorText,
        isError: true,
        failedPrompt: trimmed,
      };
      setMessages((prev) => [...prev, errorMessage]);
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
        setIsLoading(false);
      }
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    sendMessage(input);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      // Block premature submission while IME composition is active (including Safari keyCode 229)
      if (e.isComposing || e.keyCode === 229) {
        return;
      }
      formRef.current?.requestSubmit();
    }
  };

  const handleRetry = (errorId, failedPrompt) => {
    if (isLoading || !failedPrompt) return;
    const errorIndex = messages.findIndex((msg) => msg.id === errorId);
    const trimmedBase =
      errorIndex > 0 && messages[errorIndex - 1]?.sender === 'user'
        ? messages.slice(0, errorIndex - 1)
        : messages.filter((msg) => msg.id !== errorId);
    sendMessage(failedPrompt, trimmedBase, activeSessionId);
  };

  const handleNewSession = () => {
    abortInFlight();
    const freshId = createSessionId();
    setActiveSessionId(freshId);
    setMessages([]);
    setInput('');
    if (isMobileLayout) {
      setIsHistoryOpen(false);
    }
    inputRef.current?.focus();
  };

  const handleSelectSession = (sessionId) => {
    if (sessionId === activeSessionId) {
      if (isMobileLayout) setIsHistoryOpen(false);
      return;
    }
    const target = sessions.find((s) => s.id === sessionId);
    if (!target) return;

    abortInFlight();
    setActiveSessionId(target.id);
    setMessages(target.messages);
    setInput('');
    if (isMobileLayout) {
      setIsHistoryOpen(false);
    }
  };

  const handleDeleteSession = (sessionId) => {
    setSessions((prev) => prev.filter((s) => s.id !== sessionId));
    if (sessionId === activeSessionId) {
      abortInFlight();
      setActiveSessionId(createSessionId());
      setMessages([]);
      setInput('');
    }
  };

  const handleClearAllHistory = () => {
    abortInFlight();
    setSessions([]);
    setActiveSessionId(createSessionId());
    setMessages([]);
    setInput('');
    if (isMobileLayout) {
      setIsHistoryOpen(false);
      historyBtnRef.current?.focus();
    }
  };

  const handleCloseHistory = useCallback(() => {
    setIsHistoryOpen(false);
    if (isMobileLayout) {
      historyBtnRef.current?.focus();
    }
  }, [isMobileLayout]);

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const dropped = e.dataTransfer?.files?.[0];
    if (dropped) {
      handleUploadFile(dropped);
    }
  };

  const hasMessages = messages.length > 0;

  return (
    <div className="app-layout">
      <HistoryDrawer
        isOpen={isHistoryOpen}
        isMobileLayout={isMobileLayout}
        sessions={sessions}
        activeSessionId={activeSessionId}
        onSelectSession={handleSelectSession}
        onNewSession={handleNewSession}
        onDeleteSession={handleDeleteSession}
        onClearAll={handleClearAllHistory}
        onClose={handleCloseHistory}
      />

      <div ref={workspaceRef} className="app-shell">
        <header className="topbar">
          <div className="topbar-inner">
            <div className="topbar-left">
              <button
                ref={historyBtnRef}
                type="button"
                className="history-toggle-btn"
                aria-expanded={isHistoryOpen}
                aria-controls="chat-history-panel"
                onClick={() => setIsHistoryOpen((prev) => !prev)}
              >
                <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="icon-sm">
                  <path
                    d="M3.5 5.5h13M3.5 10h13M3.5 14.5h8.5"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                </svg>
                <span>History</span>
                {sessions.length > 0 && (
                  <span className="history-count">{sessions.length}</span>
                )}
              </button>

              <div className="brand">
                <h1 className="brand-title">Tutor</h1>
                <span className="brand-divider" aria-hidden="true">/</span>
                <p className="brand-subtitle">Document-grounded study assistant</p>
              </div>
            </div>

            <div className="topbar-actions">
              <button
                type="button"
                className="new-session-btn"
                onClick={() => setIsEvalOpen(true)}
                disabled={!documentInfo || isUploading}
              >
                Evaluate
              </button>
              <button
                type="button"
                className="new-session-btn"
                onClick={handleNewSession}
                disabled={!hasMessages && !isLoading}
              >
                New session
              </button>
            </div>
          </div>

          <div className="doc-bar">
            <div className="doc-bar-inner">
              <input
                ref={fileInputRef}
                id="pdf-upload-input"
                type="file"
                accept="application/pdf,.pdf"
                className="visually-hidden"
                onChange={(e) => handleUploadFile(e.target.files?.[0])}
                disabled={isUploading}
              />

              {isUploading ? (
                <div className="doc-status" role="progressbar" aria-label="Indexing PDF">
                  <span className="doc-status-text">Indexing PDF with embeddings&hellip;</span>
                </div>
              ) : documentInfo ? (
                <div className="doc-active">
                  <div className="doc-info">
                    <span className="doc-name">{documentInfo.filename}</span>
                    <span className="doc-meta">
                      {documentInfo.page_count ? `${documentInfo.page_count} pages` : ''}
                      {documentInfo.page_count && documentInfo.chunk_count ? ' · ' : ''}
                      {documentInfo.chunk_count ? `${documentInfo.chunk_count} chunks` : ''}
                    </span>
                  </div>
                  <div className="doc-actions">
                    <button
                      type="button"
                      className="doc-action-btn"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      Replace PDF
                    </button>
                    <button
                      type="button"
                      className="doc-action-btn muted"
                      onClick={handleRemoveDocument}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ) : (
                <div className="doc-empty-bar">
                  <span className="doc-empty-label">No PDF indexed</span>
                  <div className="doc-actions">
                    {hasSamplePdf && (
                      <button
                        type="button"
                        className="doc-action-btn"
                        onClick={handleIndexSample}
                      >
                        Load sample.pdf
                      </button>
                    )}
                    <button
                      type="button"
                      className="doc-action-btn"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      Upload PDF
                    </button>
                  </div>
                </div>
              )}
            </div>

            {docError && (
              <div className="doc-error-banner" role="alert">
                <span>{docError}</span>
                <button
                  type="button"
                  className="doc-error-dismiss"
                  onClick={() => setDocError('')}
                  aria-label="Dismiss error"
                >
                  Dismiss
                </button>
              </div>
            )}
          </div>
        </header>

        <main className="thread-viewport" aria-label="Study conversation">
          <div className="thread-column">
            {!hasMessages ? (
              !documentInfo ? (
                <section className="empty-state" aria-labelledby="empty-heading">
                  <h2 id="empty-heading" className="empty-heading">
                    Study directly from your PDF
                  </h2>
                  <p className="empty-description">
                    Upload a text-based PDF to index it into ChromaDB and ask questions grounded
                    strictly in its pages with Cross-Encoder reranking and source citations.
                  </p>

                  <div
                    className={`dropzone ${isDraggingFile ? 'is-dragging' : ''}`}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDraggingFile(true);
                    }}
                    onDragLeave={() => setIsDraggingFile(false)}
                    onDrop={handleDrop}
                  >
                    <p className="dropzone-title">
                      Drop a PDF here, or select a file from your computer
                    </p>
                    <p className="dropzone-note">Text-based PDFs up to 25 MB</p>
                    <div className="dropzone-actions">
                      <button
                        type="button"
                        className="dropzone-btn"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={isUploading}
                      >
                        Choose PDF
                      </button>
                      {hasSamplePdf && (
                        <button
                          type="button"
                          className="dropzone-btn secondary"
                          onClick={handleIndexSample}
                          disabled={isUploading}
                        >
                          Use sample.pdf
                        </button>
                      )}
                    </div>
                  </div>
                </section>
              ) : (
                <section className="empty-state" aria-labelledby="empty-heading">
                  <h2 id="empty-heading" className="empty-heading">
                    Ask anything about {documentInfo.filename}
                  </h2>
                  <p className="empty-description">
                    Answers are grounded in retrieved passages from your PDF and include page
                    citations.
                  </p>

                  <div className="starter-section">
                    <p className="starter-label" id="starter-list-label">
                      Suggested questions
                    </p>
                    <ul className="starter-list" aria-labelledby="starter-list-label">
                      {DOCUMENT_STARTERS.map((prompt) => (
                        <li key={prompt}>
                          <button
                            type="button"
                            className="starter-btn"
                            onClick={() => sendMessage(prompt, [], activeSessionId)}
                            disabled={isLoading || isUploading}
                          >
                            <span className="starter-text">{prompt}</span>
                            <span className="starter-arrow" aria-hidden="true">
                              &rarr;
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                </section>
              )
            ) : (
              <div className="messages-list" role="log" aria-live="polite" aria-relevant="additions">
                {messages.map((msg) =>
                  msg.sender === 'user' ? (
                    <article key={msg.id} className="turn turn-user">
                      <div className="user-bubble">
                        <span className="visually-hidden">You asked: </span>
                        <p className="user-text">{msg.text}</p>
                      </div>
                    </article>
                  ) : (
                    <article
                      key={msg.id}
                      className={`turn turn-ai ${msg.isError ? 'turn-error' : ''}`}
                    >
                      <div className="turn-header">
                        <span className="turn-role">{msg.isError ? 'Connection issue' : 'Tutor'}</span>
                        {!msg.isError && <CopyButton text={msg.text} />}
                      </div>

                      {msg.isError ? (
                        <div className="error-panel" role="alert">
                          <p>{msg.text}</p>
                          {msg.failedPrompt && (
                            <button
                              type="button"
                              className="retry-btn"
                              onClick={() => handleRetry(msg.id, msg.failedPrompt)}
                              disabled={isLoading}
                            >
                              Try again
                            </button>
                          )}
                        </div>
                      ) : (
                        <>
                          <MessageContent text={msg.text} />
                          <SourcesDisclosure sources={msg.sources} />
                        </>
                      )}
                    </article>
                  )
                )}

                {isLoading && (
                  <div
                    className="turn turn-ai turn-loading"
                    role="progressbar"
                    aria-label="Searching document and preparing explanation"
                  >
                    <div className="turn-header">
                      <span className="turn-role">Tutor</span>
                    </div>
                    <div className="thinking-indicator">
                      <span className="thinking-dots" aria-hidden="true">
                        <span />
                        <span />
                        <span />
                      </span>
                      <span className="thinking-label">Searching document</span>
                    </div>
                  </div>
                )}

                <div ref={messagesEndRef} className="scroll-anchor" />
              </div>
            )}
          </div>
        </main>

        <footer className="composer-dock">
          <div className="composer-column">
            <form ref={formRef} className="composer-form" onSubmit={handleSubmit}>
              <label htmlFor="chat-input" className="visually-hidden">
                Ask a question
              </label>
              <div className="composer-field" data-replicated-value={input}>
                <textarea
                  ref={inputRef}
                  id="chat-input"
                  rows={1}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder={
                    documentInfo
                      ? `Ask about ${documentInfo.filename}...`
                      : 'Upload a PDF above, then ask a question...'
                  }
                  disabled={isLoading || isUploading}
                />
              </div>
              <button
                type="submit"
                className="send-btn"
                disabled={isLoading || isUploading || !input.trim()}
                aria-label="Send question"
              >
                <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="send-icon">
                  <path
                    d="M10 15V5m0 0L5.5 9.5M10 5l4.5 4.5"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            </form>
            <p className="composer-hint">
              <kbd>Enter</kbd> to send &middot; <kbd>Shift</kbd> + <kbd>Enter</kbd> for a new line
            </p>
          </div>
        </footer>
      </div>
      <EvaluationModal
        isOpen={isEvalOpen}
        onClose={() => setIsEvalOpen(false)}
        apiBase={API_BASE}
        documentInfo={documentInfo}
      />
    </div>
  );
}
