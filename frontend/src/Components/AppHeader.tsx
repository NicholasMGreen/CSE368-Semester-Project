import React, { useEffect, useState } from 'react';

const HEALTH_URL = 'http://localhost:8000/health';
const POLL_MS = 30_000;

type ModelStatus = 'checking' | 'ok' | 'model_missing' | 'ollama_down' | 'backend_down';

interface AppHeaderProps {
  // Shown only on the results screen: starts over with an empty form.
  onNewReview?: () => void;
}

const STATUS_TEXT: Record<ModelStatus, { label: string; detail: string }> = {
  checking: { label: 'Checking model…', detail: 'Looking for the local backend.' },
  ok: {
    label: 'Local model ready',
    detail: 'Reviews run on this computer through Ollama. Your resume never leaves this machine.',
  },
  model_missing: {
    label: 'Model not installed',
    detail: 'Ollama is running but the model is missing. Run: ollama pull llama3.2:3b',
  },
  ollama_down: {
    label: 'Ollama not running',
    detail: 'Start Ollama (ollama serve), then try again.',
  },
  backend_down: {
    label: 'Backend offline',
    detail: 'Start the backend: cd backend && python main.py',
  },
};

const LogoMark: React.FC = () => (
  <svg className="logo-mark" viewBox="0 0 32 32" aria-hidden="true">
    <rect width="32" height="32" rx="8" fill="var(--primary)" />
    <path d="M10 8h8l4 4v12a1 1 0 0 1-1 1H10a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" fill="var(--color-surface)" />
    <path d="M18 8v4h4" fill="none" stroke="var(--primary-hover)" strokeWidth="1.2" />
    <path d="M12 15h6M12 18h4" stroke="var(--primary)" strokeWidth="1.6" strokeLinecap="round" />
    <path
      d="M17.5 20.6l1.6 1.6 3.2-3.4"
      fill="none"
      stroke="var(--primary)"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const AppHeader: React.FC<AppHeaderProps> = ({ onNewReview }) => {
  const [status, setStatus] = useState<ModelStatus>('checking');
  const [model, setModel] = useState('');

  // Poll the backend so the pill reflects reality if Ollama is started or
  // stopped while the page is open.
  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      try {
        const response = await fetch(HEALTH_URL);
        const data = await response.json();
        if (cancelled) return;
        setStatus((data.status as ModelStatus) ?? 'backend_down');
        setModel(data.model ?? '');
      } catch {
        if (!cancelled) setStatus('backend_down');
      }
    };
    check();
    const timer = window.setInterval(check, POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  const text = STATUS_TEXT[status];

  return (
    <header className="app-header">
      <div className="app-header-inner">
        <a className="brand" href="/" aria-label="AI Resume Reviewer home">
          <LogoMark />
          <span className="brand-name">AI Resume Reviewer</span>
        </a>

        <div className="header-actions">
          <span className={`model-status status-${status}`} title={text.detail} tabIndex={0}>
            <span className="status-dot" aria-hidden="true" />
            <span className="status-label">{text.label}</span>
            {status === 'ok' && model && <span className="status-model">{model}</span>}
          </span>
          {onNewReview && (
            <button type="button" className="new-review-button" onClick={onNewReview}>
              New review
            </button>
          )}
        </div>
      </div>
    </header>
  );
};

export default AppHeader;
