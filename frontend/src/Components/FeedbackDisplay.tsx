import React, { useEffect, useRef, useState } from 'react';
import type { Annotation, AnalysisResults, ResumeLine } from '../types';
import ResumeDocument from './ResumeDocument';
import FeedbackPanel from './FeedbackPanel';

// Kept so existing imports of the type from this file keep working.
export type { AnalysisResults, ResumeLine } from '../types';

interface FeedbackDisplayProps {
  results: AnalysisResults;
  resumeText: string;
  onBack: () => void;
}

// The model has returned a bare string where a list belongs, and calling .map on
// that crashed the whole page. The backend normalizes these now; this is a second
// line of defence so a malformed response degrades instead of going blank.
const toList = <T,>(value: unknown): T[] => {
  if (Array.isArray(value)) return value as T[];
  if (value === null || value === undefined || value === '') return [];
  return [value as T];
};

type Tab = 'overview' | 'resume';

const FeedbackDisplay: React.FC<FeedbackDisplayProps> = ({ results, resumeText, onBack }) => {
  const annotations = toList<Annotation>(results.annotations).filter(
    (anno) => typeof anno?.line_id === 'number',
  );
  const lines = toList<ResumeLine>(results.resume_lines);
  const matchedSkills = toList<string>(results.matched_skills);
  const missingSkills = toList<string>(results.missing_skills);
  const recommendations = toList<string>(results.recommendations);
  const keywords = toList<string>(results.keywords);

  const [tab, setTab] = useState<Tab>('overview');
  const tabsRef = useRef<HTMLDivElement>(null);
  const [activeLineId, setActiveLineId] = useState<number | null>(null);
  const [unplacedLineIds, setUnplacedLineIds] = useState<number[]>([]);
  // "Good as-is" starts hidden: it's the least useful and makes the page busy.
  const [visibleTypes, setVisibleTypes] = useState<Set<string>>(
    () => new Set(['improvement', 'missing']),
  );

  const toggleType = (type: string) => {
    setVisibleTypes((current) => {
      const next = new Set(current);
      if (next.has(type)) next.delete(type);
      else next.add(type);
      return next;
    });
  };

  const selectLine = (lineId: number) => {
    setActiveLineId(lineId);
    // Selecting a hidden type's line (e.g. from a card) should make it visible.
    const anno = annotations.find((item) => item.line_id === lineId);
    if (anno && !visibleTypes.has(anno.type)) toggleType(anno.type);
  };

  // The resume view fills the window below the tabs, so line the tabs up with
  // the top of the window when it opens.
  useEffect(() => {
    if (tab === 'resume') tabsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [tab]);

  const actionable = annotations.filter((anno) => anno.type !== 'match').length;

  return (
    <div className={`feedback-display-container ${tab === 'resume' ? 'wide' : ''}`}>
      <div className="feedback-header">
        <button className="back-button" onClick={onBack}>← Back to editor</button>
        <h2>Resume Analysis Results</h2>
      </div>

      <div className="results-tabs" ref={tabsRef} role="tablist" aria-label="Results views">
        <button
          role="tab"
          aria-selected={tab === 'overview'}
          className={tab === 'overview' ? 'active' : ''}
          onClick={() => setTab('overview')}
        >
          Overview
        </button>
        <button
          role="tab"
          aria-selected={tab === 'resume'}
          className={tab === 'resume' ? 'active' : ''}
          onClick={() => setTab('resume')}
        >
          Resume
          {actionable > 0 && <span className="tab-badge">{actionable}</span>}
        </button>
      </div>

      {tab === 'overview' && (
        <div className="overview" role="tabpanel">
          <section className="score-section">
            <div className="score-circle">
              <span className="score-value">{results.match_score}</span>
              <span className="score-label">Match Score</span>
            </div>
            <div className="overall-assessment">
              <h3>Overall Assessment</h3>
              <p>{results.overall_assessment}</p>
            </div>
          </section>

          {annotations.length > 0 && (
            <button className="resume-cta" onClick={() => setTab('resume')}>
              <span>
                <strong>{actionable} suggestion{actionable === 1 ? '' : 's'}</strong> marked on your resume
              </span>
              <span className="cta-arrow">View resume →</span>
            </button>
          )}

          <div className="overview-grid">
            <div className="overview-column">
              <section className="recommendations-section">
                <h3>Recommendations</h3>
                <ul>
                  {recommendations.map((rec, i) => <li key={i}>{rec}</li>)}
                </ul>
              </section>
              <section className="experience-section">
                <h3>Work Experience</h3>
                <p>{results.experience_feedback || 'No feedback on work experience.'}</p>
              </section>
            </div>

            <div className="overview-column">
              <section className="skills-section">
                <h3>Skills Analysis</h3>
                <div className="skills-group">
                  <h4>Matched Skills</h4>
                  <div className="tags">
                    {matchedSkills.map((skill) => <span key={skill} className="tag match">{skill}</span>)}
                  </div>
                </div>
                <div className="skills-group">
                  <h4>Missing Skills</h4>
                  <div className="tags">
                    {missingSkills.map((skill) => <span key={skill} className="tag missing">{skill}</span>)}
                  </div>
                </div>
              </section>
              <section className="keywords-section">
                <h3>Suggested Keywords</h3>
                <div className="tags">
                  {keywords.map((kw) => <span key={kw} className="tag keyword">{kw}</span>)}
                </div>
              </section>
            </div>
          </div>
        </div>
      )}

      {tab === 'resume' && (
        <div className="resume-workspace" role="tabpanel">
          <ResumeDocument
            file={results.sourceFile ?? null}
            lines={lines.length ? lines : resumeText.split('\n').filter(Boolean).map((text, id) => ({ id, text }))}
            annotations={annotations}
            visibleTypes={visibleTypes}
            activeLineId={activeLineId}
            onSelectLine={selectLine}
            onUnplaced={setUnplacedLineIds}
          />
          <FeedbackPanel
            annotations={annotations}
            lines={lines}
            visibleTypes={visibleTypes}
            onToggleType={toggleType}
            activeLineId={activeLineId}
            onSelectLine={selectLine}
            unplacedLineIds={unplacedLineIds}
          />
        </div>
      )}

      <style>{`
        .feedback-display-container {
          width: 100%;
          max-width: 1100px;
          margin: 0 auto 32px;
          text-align: left;
        }
        .feedback-display-container.wide { max-width: 1200px; }
        .feedback-header {
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          gap: 8px;
          margin-bottom: 20px;
        }
        .feedback-header h2 { margin: 0; }
        .back-button {
          background: none;
          border: none;
          color: var(--primary);
          cursor: pointer;
          font-weight: 500;
          font-size: 0.95rem;
          padding: 4px 0;
        }
        .back-button:hover { color: var(--primary-hover); text-decoration: underline; }
        .back-button:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; border-radius: 4px; }

        /* Tabs */
        .results-tabs {
          display: inline-flex;
          gap: 4px;
          padding: 4px;
          margin-bottom: 24px;
          scroll-margin-top: 76px; /* below the 60px sticky header */
          background: #eef2f0;
          border-radius: var(--radius-m);
        }
        .results-tabs button {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          padding: 8px 20px;
          border: none;
          border-radius: 9px;
          background: transparent;
          color: var(--on-surface-variant);
          font-size: 0.95rem;
          cursor: pointer;
          transition: background-color 0.15s, color 0.15s;
        }
        .results-tabs button:hover { color: var(--on-surface); }
        .results-tabs button.active {
          background: var(--surface);
          color: var(--on-surface);
          box-shadow: var(--shadow-sm);
        }
        .results-tabs button:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
        .tab-badge {
          min-width: 22px;
          padding: 1px 7px;
          border-radius: 999px;
          background: #fef3c7;
          color: #92400e;
          font-size: 0.75rem;
          font-weight: 600;
          text-align: center;
        }

        /* Overview */
        .overview { display: flex; flex-direction: column; gap: 24px; }
        .overview-grid {
          display: grid;
          grid-template-columns: minmax(0, 1fr) 360px;
          gap: 24px;
        }
        .overview-column { display: flex; flex-direction: column; gap: 24px; }
        .overview section {
          background: var(--surface);
          padding: 24px;
          border-radius: var(--radius-l);
          box-shadow: var(--shadow);
        }
        .overview section h3 { margin-top: 0; }
        .score-section { display: flex; align-items: center; gap: 32px; }
        .score-circle {
          width: 120px;
          height: 120px;
          border-radius: 50%;
          border: 8px solid var(--primary);
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }
        .score-value { font-size: 2.5rem; font-weight: 700; color: var(--primary); line-height: 1; }
        .score-label { font-size: 0.75rem; text-transform: uppercase; color: var(--on-surface-variant); }
        .overall-assessment p { margin: 0; }
        .resume-cta {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
          padding: 16px 24px;
          border: 1px solid #fde68a;
          border-radius: var(--radius-l);
          background: #fffbeb;
          color: var(--on-surface);
          font-size: 1rem;
          text-align: left;
          cursor: pointer;
          transition: border-color 0.15s, box-shadow 0.15s;
        }
        .resume-cta:hover { border-color: #f59e0b; box-shadow: var(--shadow-sm); }
        .cta-arrow { color: #b45309; font-weight: 600; white-space: nowrap; }
        .tags { display: flex; flex-wrap: wrap; gap: 8px; }
        .tag { padding: 4px 12px; border-radius: 16px; font-size: 0.85rem; font-weight: 500; }
        .tag.match { background: #e6f4ea; color: #1e8e3e; }
        .tag.missing { background: #fce8e6; color: #d93025; }
        .tag.keyword { background: #e8f0fe; color: #1a73e8; }
        .skills-group { margin-bottom: 20px; }
        .skills-group:last-child { margin-bottom: 0; }
        .skills-group h4 { margin: 0 0 8px 0; font-size: 0.9rem; color: var(--on-surface-variant); }
        .overview ul { margin: 0; padding-left: 20px; }
        .overview li { margin-bottom: 8px; color: var(--on-surface); }

        /* Resume workspace: document on a gray canvas, feedback panel on the right */
        .resume-workspace {
          display: grid;
          grid-template-columns: minmax(0, 1fr) 360px;
          height: calc(100vh - 156px);
          min-height: 560px;
          border: 1px solid var(--outline);
          border-radius: var(--radius-l);
          overflow: hidden;
          background: var(--surface);
          box-shadow: var(--shadow);
        }
        .doc-canvas {
          overflow: auto;
          padding: 32px;
          background: #e9edeb;
        }
        .doc-status, .doc-notice {
          max-width: 816px;
          margin: 0 auto 16px;
          color: var(--on-surface-variant);
          font-size: 0.9rem;
        }
        .doc-status { text-align: center; padding-top: 80px; }
        .doc-notice {
          padding: 10px 14px;
          background: #fff;
          border-radius: var(--radius-s);
          border-left: 3px solid var(--warning);
        }
        .doc-page {
          position: relative;
          margin: 0 auto 24px;
          background: #fff;
          box-shadow: 0 1px 3px rgba(15, 23, 42, 0.12), 0 8px 24px rgba(15, 23, 42, 0.08);
        }
        .doc-page img { display: block; width: 100%; height: 100%; user-select: none; }

        .doc-highlight {
          position: absolute;
          box-sizing: content-box;
          margin: -1px 0 0 -3px;
          padding: 1px 3px;
          border-radius: 3px;
          cursor: pointer;
          mix-blend-mode: multiply;
          transition: background-color 0.15s, box-shadow 0.15s;
        }
        .doc-highlight.type-improvement { background: rgba(250, 204, 21, 0.38); }
        .doc-highlight.type-missing { background: rgba(248, 113, 113, 0.32); }
        .doc-highlight.type-match { background: rgba(52, 211, 153, 0.26); }
        .doc-highlight.type-improvement:hover, .doc-highlight.type-improvement.active { background: rgba(250, 204, 21, 0.6); }
        .doc-highlight.type-missing:hover, .doc-highlight.type-missing.active { background: rgba(248, 113, 113, 0.5); }
        .doc-highlight.type-match:hover, .doc-highlight.type-match.active { background: rgba(52, 211, 153, 0.42); }
        .doc-highlight.active { box-shadow: 0 0 0 2px rgba(15, 23, 42, 0.55); }
        .doc-highlight:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }

        /* Formatted text view */
        .doc-page.sheet {
          max-width: 816px;
          padding: 56px 64px;
          font-size: 0.92rem;
          line-height: 1.55;
          color: #111827;
        }
        .sheet-line { padding: 1px 0; }
        .sheet-line[role="button"] { cursor: pointer; }
        .sheet-name { font-size: 1.6rem; font-weight: 700; letter-spacing: -0.01em; margin-bottom: 2px; }
        .sheet-contact { font-size: 0.85rem; color: #4b5563; }
        .sheet-heading {
          margin-top: 18px;
          margin-bottom: 4px;
          padding-bottom: 3px;
          border-bottom: 1px solid #d1d5db;
          font-size: 0.78rem;
          font-weight: 700;
          letter-spacing: 0.08em;
        }
        .sheet-role { font-weight: 600; margin-top: 8px; }
        .sheet-bullet { position: relative; padding-left: 16px; }
        .sheet-bullet::before { content: '•'; position: absolute; left: 3px; color: #6b7280; }
        .sheet-empty { color: var(--on-surface-variant); }
        .sheet .doc-highlight {
          position: static;
          margin: 0;
          padding: 1px 2px;
          mix-blend-mode: normal;
          -webkit-box-decoration-break: clone;
          box-decoration-break: clone;
        }

        /* Feedback panel */
        .feedback-panel {
          display: flex;
          flex-direction: column;
          min-height: 0;
          border-left: 1px solid var(--outline);
          background: var(--surface);
        }
        .panel-header {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 18px 20px 10px;
        }
        .panel-header h3 { margin: 0; font-size: 1.05rem; }
        .panel-count {
          padding: 1px 8px;
          border-radius: 999px;
          background: #eef2f0;
          color: var(--on-surface-variant);
          font-size: 0.8rem;
          font-weight: 600;
        }
        .panel-filters {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
          padding: 4px 20px 14px;
          border-bottom: 1px solid var(--outline);
        }
        .filter-chip {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 4px 10px;
          border: 1px solid var(--outline);
          border-radius: 999px;
          background: var(--surface);
          color: var(--on-surface-variant);
          font-size: 0.8rem;
          cursor: pointer;
          transition: background-color 0.15s, border-color 0.15s, color 0.15s;
        }
        .filter-chip:hover:not(:disabled) { border-color: var(--outline-hover); }
        .filter-chip.on { color: var(--on-surface); background: #f8faf9; border-color: #cbd5d1; }
        .filter-chip:not(.on) .chip-dot { opacity: 0.3; }
        .filter-chip:disabled { opacity: 0.45; cursor: default; }
        .filter-chip:focus-visible { outline: 2px solid var(--primary); outline-offset: 1px; }
        .chip-count { font-weight: 600; }
        .chip-dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
        .type-improvement .chip-dot { background: #f59e0b; }
        .type-missing .chip-dot { background: #ef4444; }
        .type-match .chip-dot { background: #10b981; }

        .panel-list {
          flex: 1;
          min-height: 0;
          overflow-y: auto;
          padding: 14px 16px 24px;
          display: flex;
          flex-direction: column;
          gap: 10px;
        }
        .panel-empty { color: var(--on-surface-variant); font-size: 0.9rem; padding: 8px 4px; }
        .feedback-card {
          padding: 12px 14px;
          border: 1px solid var(--outline);
          border-left-width: 3px;
          border-radius: 10px;
          background: var(--surface);
          cursor: pointer;
          transition: border-color 0.15s, box-shadow 0.15s;
        }
        .feedback-card.type-improvement { border-left-color: #f59e0b; }
        .feedback-card.type-missing { border-left-color: #ef4444; }
        .feedback-card.type-match { border-left-color: #10b981; }
        .feedback-card:hover { box-shadow: var(--shadow-sm); border-color: var(--outline-hover); }
        .feedback-card.active {
          border-color: #94a3b8;
          box-shadow: 0 0 0 1px #94a3b8, var(--shadow);
        }
        .feedback-card.type-improvement.active { border-left-color: #f59e0b; }
        .feedback-card.type-missing.active { border-left-color: #ef4444; }
        .feedback-card.type-match.active { border-left-color: #10b981; }
        .feedback-card:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
        .card-type {
          display: flex;
          align-items: center;
          gap: 6px;
          font-size: 0.72rem;
          font-weight: 600;
          letter-spacing: 0.04em;
          text-transform: uppercase;
          color: var(--on-surface-variant);
        }
        .card-unplaced {
          margin-left: auto;
          padding: 0 6px;
          border-radius: 4px;
          background: #f1f5f9;
          font-weight: 500;
          text-transform: none;
          letter-spacing: 0;
        }
        .card-quote {
          margin: 8px 0 6px;
          padding-left: 10px;
          border-left: 2px solid var(--outline);
          color: #334155;
          font-size: 0.85rem;
          display: -webkit-box;
          -webkit-line-clamp: 2;
          -webkit-box-orient: vertical;
          overflow: hidden;
        }
        .feedback-card.active .card-quote { -webkit-line-clamp: unset; }
        .card-feedback { margin: 0; font-size: 0.88rem; color: var(--on-surface); line-height: 1.5; }
        .card-rewrite {
          margin-top: 10px;
          padding: 8px 10px;
          border-radius: 8px;
          background: #ecfdf5;
        }
        .rewrite-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          font-size: 0.7rem;
          font-weight: 600;
          letter-spacing: 0.04em;
          text-transform: uppercase;
          color: var(--primary-hover);
        }
        .card-rewrite p { margin: 4px 0 0; font-size: 0.86rem; line-height: 1.5; }
        .copy-button {
          border: none;
          background: none;
          color: var(--primary-hover);
          font-size: 0.75rem;
          font-weight: 600;
          cursor: pointer;
          padding: 2px 4px;
          border-radius: 4px;
        }
        .copy-button:hover { background: #d1fae5; }

        @media (max-width: 900px) {
          .overview-grid, .resume-workspace { grid-template-columns: 1fr; }
          .resume-workspace { height: auto; }
          .feedback-panel { border-left: none; border-top: 1px solid var(--outline); max-height: 60vh; }
        }
      `}</style>
    </div>
  );
};

export default FeedbackDisplay;
