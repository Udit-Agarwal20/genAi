import { useEffect, useRef, useState } from 'react';

const DEFAULT_ROWS = [
  { id: 'eval-1', question: '', relevant_text: '' },
];

export default function EvaluationModal({ isOpen, onClose, apiBase, documentInfo }) {
  const [rows, setRows] = useState(DEFAULT_ROWS);
  const [k, setK] = useState(5);
  const [isRunning, setIsRunning] = useState(false);
  const [error, setError] = useState('');
  const [report, setReport] = useState(null);

  const dialogRef = useRef(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isOpen && dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  // Fallback light-dismiss for browsers without <dialog closedby="any">
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return undefined;

    const outside = (e) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };

    let pressedOutside = false;
    const onPointerDown = (e) => {
      pressedOutside = outside(e);
    };
    const onPointerUp = (e) => {
      if (pressedOutside && outside(e)) {
        dialog.close();
      }
    };

    dialog.addEventListener('pointerdown', onPointerDown);
    dialog.addEventListener('pointerup', onPointerUp);
    return () => {
      dialog.removeEventListener('pointerdown', onPointerDown);
      dialog.removeEventListener('pointerup', onPointerUp);
    };
  }, []);

  const handleCloseEvent = () => {
    const dialog = dialogRef.current;
    if (dialog) {
      dialog.returnValue = '';
    }
    onClose();
  };

  const handleRowChange = (id, field, value) => {
    setRows((prev) =>
      prev.map((row) => (row.id === id ? { ...row, [field]: value } : row))
    );
  };

  const handleAddRow = () => {
    setRows((prev) => [
      ...prev,
      { id: `eval-${Date.now()}-${prev.length}`, question: '', relevant_text: '' },
    ]);
  };

  const handleRemoveRow = (id) => {
    setRows((prev) => (prev.length > 1 ? prev.filter((row) => row.id !== id) : prev));
  };

  const handleRun = async (e) => {
    e.preventDefault();
    if (isRunning) return;

    const validItems = rows
      .map((row) => ({
        question: row.question.trim(),
        relevant_text: row.relevant_text.trim(),
      }))
      .filter((row) => row.question && row.relevant_text);

    if (validItems.length === 0) {
      setError('Add at least one question and an expected phrase from your PDF.');
      return;
    }

    setError('');
    setIsRunning(true);

    try {
      const response = await fetch(`${apiBase}/evaluate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ k: Number(k), items: validItems }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.detail || 'Evaluation failed.');
      }
      setReport(data);
    } catch (err) {
      setError(
        err.message === 'Failed to fetch'
          ? 'Could not connect to the backend on port 8000.'
          : err.message
      );
    } finally {
      setIsRunning(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="eval-dialog"
      closedby="any"
      aria-labelledby="eval-dialog-title"
      onClose={handleCloseEvent}
    >
      <div className="eval-shell">
        <div className="eval-header">
          <div>
            <h1 id="eval-dialog-title" className="eval-title">
              Retrieval evaluation
            </h1>
            <p className="eval-subtitle">
              Measure Hit Rate@{k} on {documentInfo ? documentInfo.filename : 'the active PDF'}
            </p>
          </div>
          <button
            type="button"
            className="eval-close-btn"
            onClick={() => dialogRef.current?.close()}
            aria-label="Close evaluation dialog"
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

        <form className="eval-form" onSubmit={handleRun}>
          <div className="eval-controls">
            <label htmlFor="eval-k-select" className="eval-k-label">
              Top K chunks
            </label>
            <select
              id="eval-k-select"
              className="eval-k-select"
              value={k}
              onChange={(e) => setK(Number(e.target.value))}
              disabled={isRunning}
            >
              <option value={3}>K = 3</option>
              <option value={5}>K = 5</option>
              <option value={10}>K = 10</option>
            </select>
          </div>

          <div className="eval-rows">
            {rows.map((row, idx) => (
              <div key={row.id} className="eval-row">
                <div className="eval-field">
                  <label htmlFor={`${row.id}-q`} className="eval-field-label">
                    Question {idx + 1}
                  </label>
                  <input
                    id={`${row.id}-q`}
                    type="text"
                    value={row.question}
                    onChange={(e) => handleRowChange(row.id, 'question', e.target.value)}
                    placeholder="e.g., What is the main objective?"
                    disabled={isRunning}
                    autoFocus={idx === 0}
                  />
                </div>
                <div className="eval-field">
                  <label htmlFor={`${row.id}-p`} className="eval-field-label">
                    Expected phrase in PDF
                  </label>
                  <input
                    id={`${row.id}-p`}
                    type="text"
                    value={row.relevant_text}
                    onChange={(e) => handleRowChange(row.id, 'relevant_text', e.target.value)}
                    placeholder="e.g., exact phrase from relevant chunk"
                    disabled={isRunning}
                  />
                </div>
                <button
                  type="button"
                  className="eval-remove-btn"
                  onClick={() => handleRemoveRow(row.id)}
                  disabled={rows.length === 1 || isRunning}
                  aria-label={`Remove question ${idx + 1}`}
                >
                  Remove
                </button>
              </div>
            ))}
          </div>

          <div className="eval-actions">
            <button
              type="button"
              className="eval-secondary-btn"
              onClick={handleAddRow}
              disabled={isRunning}
            >
              + Add test case
            </button>
            <button
              type="submit"
              className="eval-primary-btn"
              disabled={isRunning || !documentInfo}
            >
              {isRunning ? 'Running…' : `Run Hit Rate@${k}`}
            </button>
          </div>
        </form>

        {error && (
          <div className="eval-error" role="alert">
            {error}
          </div>
        )}

        {report && (
          <div className="eval-results">
            <div className="eval-summary">
              <span className="eval-score">
                Hit Rate@{report.k}: {(report.score * 100).toFixed(1)}%
              </span>
              <span className="eval-counts">
                {report.hits} of {report.total} matched
              </span>
            </div>

            <div className="eval-table-wrap">
              <table className="eval-table">
                <caption className="visually-hidden">
                  Retrieval evaluation results per question
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Question</th>
                    <th scope="col">Phrase</th>
                    <th scope="col">Status</th>
                    <th scope="col">Pages</th>
                  </tr>
                </thead>
                <tbody>
                  {report.results.map((item, idx) => (
                    <tr key={idx}>
                      <td>{item.question}</td>
                      <td>{item.relevant_text}</td>
                      <td>
                        <span className={`eval-badge ${item.found ? 'hit' : 'miss'}`}>
                          {item.found ? 'Hit' : 'Miss'}
                        </span>
                      </td>
                      <td>
                        {item.matched_pages.length > 0
                          ? item.matched_pages.map((p) => `p.${p}`).join(', ')
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}

