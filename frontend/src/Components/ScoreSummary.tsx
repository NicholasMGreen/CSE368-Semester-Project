import React, { useEffect, useRef, useState } from 'react';
import AiLabel from './AiLabel';

interface ScoreSummaryProps {
  score: number;
  assessment: string;
  model?: string;
  matchedCount: number;
  missingCount: number;
}

// Reading aids for the number, not part of how it is made. The cut-offs line up
// with the evaluation: strong pairs scored 70-80, weak ones 30-40.
const BANDS = [
  { min: 70, label: 'Strong overlap', className: 'band-strong' },
  { min: 40, label: 'Some overlap', className: 'band-some' },
  { min: 0, label: 'Low overlap', className: 'band-low' },
];

const bandFor = (score: number) => BANDS.find((band) => score >= band.min) ?? BANDS[BANDS.length - 1];

// Same input submitted twice per pair (evaluation/FINDINGS.md). Shown in the
// "Can shift" explanation so the variance is concrete, not just a claim.
const TEST_RUNS = [
  { label: 'Backend engineer → backend job', runs: [70, 80] },
  { label: 'Teacher turned developer → junior frontend', runs: [60, 60] },
  { label: 'Staff engineer → entry-level job', runs: [60, 30] },
  { label: 'New grad → software intern', runs: [60, 80] },
  { label: 'Data analyst → ML engineer', runs: [30, 40] },
];

type TopicId = 'ai' | 'text' | 'shift';

const Icon: React.FC<{ topic: TopicId }> = ({ topic }) => {
  const common = {
    width: 20,
    height: 20,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
  if (topic === 'ai') {
    return (
      <svg {...common}>
        <rect x="4" y="8" width="16" height="12" rx="3" />
        <path d="M12 8V4M9 4h6M9 13v1M15 13v1M10 17h4" />
      </svg>
    );
  }
  if (topic === 'text') {
    return (
      <svg {...common}>
        <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
        <path d="M14 3v5h5M9 13h6M9 17h6" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M4 7h3a5 5 0 0 1 5 5 5 5 0 0 0 5 5h3M4 17h3a5 5 0 0 0 3.5-1.5M13.5 8.5A5 5 0 0 1 17 7h3" />
      <path d="M18 4l3 3-3 3M18 14l3 3-3 3" />
    </svg>
  );
};

const TOPICS: { id: TopicId; title: string; teaser: string; heading: string }[] = [
  {
    id: 'ai',
    title: "An AI's opinion",
    teaser: 'A local AI model read both and picked the number.',
    heading: 'How the number is made',
  },
  {
    id: 'text',
    title: 'Not a hiring prediction',
    teaser: 'Never tested on real hiring decisions, and it only sees text.',
    heading: "Why it's not your chance of getting hired",
  },
  {
    id: 'shift',
    title: 'Can shift',
    teaser: 'Running it again can move it up to 30 points.',
    heading: 'Why the score can change',
  },
];

// Spec 3.4: show the score, say how it is generated, and say why it is not a
// probability of getting the job. Three short tiles carry the gist; each opens a
// dialog with the longer explanation, so the page stays light to read.
const ScoreSummary: React.FC<ScoreSummaryProps> = ({
  score,
  assessment,
  model,
  matchedCount,
  missingCount,
}) => {
  const [openTopic, setOpenTopic] = useState<TopicId | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const safeScore = Math.max(0, Math.min(100, Math.round(Number(score) || 0)));
  const band = bandFor(safeScore);
  const modelName = model || 'a small AI model';

  // The native dialog gives focus trapping, Escape to close and focus return to
  // the tile for free.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (openTopic && !dialog.open) dialog.showModal();
    if (!openTopic && dialog.open) dialog.close();
  }, [openTopic]);

  const topic = TOPICS.find((item) => item.id === openTopic);

  // Every topic stays rendered, stacked in one grid cell, so the dialog is as tall
  // as the longest topic and doesn't jump when switching. Hidden ones are inert.
  const panelProps = (id: TopicId) => {
    const active = id === openTopic;
    return {
      className: `dialog-content topic-panel${active ? ' active' : ''}`,
      'aria-hidden': !active,
      inert: !active,
    };
  };

  return (
    <section className="score-section">
      <div className="score-top">
        <div
          className={`score-ring ${band.className}`}
          style={{ '--score': safeScore } as React.CSSProperties}
          role="img"
          aria-label={`Match score ${safeScore} out of 100, ${band.label.toLowerCase()}`}
        >
          <div className="score-ring-inner">
            <span className="score-value">{safeScore}</span>
            <span className="score-out-of">/ 100</span>
          </div>
        </div>
        <div className="score-intro">
          <div className="score-heading">
            <span className="score-label">Match score<AiLabel /></span>
            <span className={`score-band ${band.className}`}>{band.label}</span>
          </div>
          <p className="score-oneliner">
            An AI&apos;s rough guess at how well your resume fits this job. Not your odds of getting hired.
          </p>
        </div>
      </div>

      <div className="score-tiles">
        {TOPICS.map((item) => (
          <button
            key={item.id}
            type="button"
            className="score-tile"
            aria-haspopup="dialog"
            onClick={() => setOpenTopic(item.id)}
          >
            <span className="tile-icon"><Icon topic={item.id} /></span>
            <span className="tile-title">{item.title}</span>
            <span className="tile-teaser">{item.teaser}</span>
            <span className="tile-more">Learn more →</span>
          </button>
        ))}
      </div>

      <div className="overall-assessment">
        <h3>Overall assessment<AiLabel /></h3>
        <p>{assessment || 'No overall assessment was returned.'}</p>
      </div>

      <dialog
        ref={dialogRef}
        className="score-dialog"
        aria-labelledby="score-dialog-title"
        onClose={() => setOpenTopic(null)}
        onClick={(event) => {
          // A click on the backdrop lands on the dialog element itself.
          if (event.target === event.currentTarget) setOpenTopic(null);
        }}
      >
        {topic && (
          <div className="dialog-body">
            <div className="dialog-header">
              <span className="tile-icon"><Icon topic={topic.id} /></span>
              <h3 id="score-dialog-title">{topic.heading}</h3>
              <button
                type="button"
                className="dialog-close"
                aria-label="Close"
                onClick={() => setOpenTopic(null)}
              >
                ×
              </button>
            </div>

            <div className="dialog-nav" role="group" aria-label="Topics about the score">
              {TOPICS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={item.id === topic.id ? 'active' : ''}
                  aria-pressed={item.id === topic.id}
                  onClick={() => setOpenTopic(item.id)}
                >
                  {item.title}
                </button>
              ))}
            </div>

            <div className="dialog-panels">
              <div {...panelProps('ai')}>
                <ol className="dialog-steps">
                  <li>
                    <strong>Your resume becomes text.</strong>
                    <span>The app pulls the words out of your file, reading scanned pages if needed.</span>
                  </li>
                  <li>
                    <strong>The AI reads it next to the job post.</strong>
                    <span>
                      {modelName} runs on this computer, so your resume never leaves it.
                    </span>
                  </li>
                  <li>
                    <strong>It picks a number from 0 to 100.</strong>
                    <span>
                      It&apos;s told to give a rough similarity estimate, not a hiring prediction. In the same
                      answer it lists the skills you match and the ones you&apos;re missing.
                    </span>
                  </li>
                </ol>
                <p className="dialog-note">
                  There&apos;s no formula or checklist behind the number. The app only checks that it&apos;s
                  between 0 and 100.
                </p>
                <p className="dialog-callout">
                  <strong>What drove your score?</strong> The AI found {matchedCount} matched and{' '}
                  {missingCount} missing skill{missingCount === 1 ? '' : 's'}. You&apos;ll find them under
                  Skills Analysis.
                </p>
              </div>

              <div {...panelProps('text')}>
                <p className="dialog-lead">
                  A 70 doesn&apos;t mean a <strong>70% chance of getting the job</strong>. Nobody has checked
                  these scores against real hiring decisions, and the AI only sees part of the picture.
                </p>
                <div className="dialog-compare">
                  <div className="compare-col sees">
                    <h4>What it sees</h4>
                    <ul>
                      <li>The words on your resume</li>
                      <li>The words in this job post</li>
                    </ul>
                  </div>
                  <div className="compare-col misses">
                    <h4>What it can&apos;t see</h4>
                    <ul>
                      <li>Interviews and referrals</li>
                      <li>Who else applied</li>
                      <li>What the recruiter cares about most</li>
                      <li>Your resume&apos;s layout and design</li>
                    </ul>
                  </div>
                </div>
                <p className="dialog-note">
                  It can also misread things. For example, it sometimes lists a skill as missing when it&apos;s
                  on your resume.
                </p>
              </div>

              <div {...panelProps('shift')}>
                <p className="dialog-lead">
                  The AI answers a little differently each time, even for the same resume and job. In our
                  tests we ran each pair twice:
                </p>
                <div className="run-axis" aria-hidden="true">
                  <span />
                  <span className="run-axis-scale"><span>0</span><span>100</span></span>
                  <span className="run-axis-label">Run 1 → 2</span>
                </div>
                <ul className="run-list" aria-label="Scores from two runs of the same resume and job">
                  {TEST_RUNS.map((item) => {
                    const [first, second] = item.runs;
                    const low = Math.min(first, second);
                    const high = Math.max(first, second);
                    return (
                      <li key={item.label}>
                        <span className="run-label">{item.label}</span>
                        <span className="run-track" aria-hidden="true">
                          <span className="run-span" style={{ left: `${low}%`, width: `${high - low}%` }} />
                          <span className="run-dot" style={{ left: `${first}%` }} />
                          <span className="run-dot" style={{ left: `${second}%` }} />
                        </span>
                        <span className="run-values">
                          {first} → {second}
                        </span>
                      </li>
                    );
                  })}
                </ul>
                <p className="dialog-callout">
                  <strong>Tip:</strong> treat a change of 20 points or less as noise. The skills and suggestions
                  below tell you more than the exact number.
                </p>
              </div>
            </div>
          </div>
        )}
      </dialog>

      <style>{`
        .score-section { display: flex; flex-direction: column; gap: 20px; }
        .score-top { display: flex; align-items: center; gap: 24px; }
        .score-ring {
          width: 112px;
          height: 112px;
          flex-shrink: 0;
          border-radius: 50%;
          display: grid;
          place-items: center;
          background: conic-gradient(var(--ring-color) calc(var(--score) * 1%), var(--color-rule) 0);
        }
        .score-ring.band-strong { --ring-color: var(--color-good); }
        .score-ring.band-some { --ring-color: var(--color-warn); }
        .score-ring.band-low { --ring-color: var(--color-bad); }
        .score-ring-inner {
          width: 90px;
          height: 90px;
          border-radius: 50%;
          background: var(--surface);
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
        }
        .score-value { font-family: var(--font-display); font-size: 2.4rem; font-weight: 600; color: var(--color-ink); line-height: 1; }
        .score-out-of { font-size: 0.78rem; color: var(--on-surface-variant); margin-top: 2px; }
        .score-heading { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
        .score-label {
          font-size: 0.75rem;
          font-weight: 600;
          letter-spacing: 0.06em;
          text-transform: uppercase;
          color: var(--on-surface-variant);
        }
        .score-band { padding: 2px 10px; border-radius: 999px; font-size: 0.82rem; font-weight: 600; }
        .score-band.band-strong { background: var(--color-good-soft); color: var(--color-good); }
        .score-band.band-some { background: var(--color-warn-soft); color: var(--color-warn); }
        .score-band.band-low { background: var(--color-bad-soft); color: var(--color-bad); }
        .score-oneliner { margin: 6px 0 0; font-size: 1.02rem; line-height: 1.5; }

        .score-tiles { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
        .score-tile {
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          gap: 4px;
          padding: 14px 16px;
          border: 1px solid var(--outline);
          border-radius: var(--radius-m);
          background: var(--color-paper);
          color: var(--on-surface);
          text-align: left;
          font: inherit;
          cursor: pointer;
          transition: border-color 0.15s, box-shadow 0.15s, background-color 0.15s;
        }
        .score-tile:hover { border-color: var(--outline-hover); background: var(--surface); box-shadow: var(--shadow-sm); }
        .score-tile:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
        .tile-icon {
          display: grid;
          place-items: center;
          width: 34px;
          height: 34px;
          border-radius: 10px;
          background: var(--primary-light);
          color: var(--primary-hover);
          flex-shrink: 0;
        }
        .tile-title { margin-top: 6px; font-weight: 600; font-size: 0.95rem; }
        .tile-teaser { font-size: 0.86rem; line-height: 1.45; color: var(--on-surface-variant); }
        .tile-more { margin-top: auto; padding-top: 6px; font-size: 0.82rem; font-weight: 600; color: var(--primary-hover); }
        .score-tile:hover .tile-more { text-decoration: underline; }

        .overall-assessment { padding-top: 18px; border-top: 1px solid var(--outline); }
        .overall-assessment h3 { margin: 0 0 6px; }
        .overall-assessment p { margin: 0; }

        .score-dialog {
          width: min(560px, calc(100vw - 32px));
          max-height: calc(100vh - 64px);
          padding: 0;
          border: none;
          border-radius: var(--radius-l);
          background: var(--surface);
          color: var(--on-surface);
          box-shadow: var(--shadow-lg);
        }
        .score-dialog::backdrop { background: var(--color-scrim); }
        .score-dialog[open] { animation: dialog-in 0.16s ease-out; }
        @keyframes dialog-in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
        .dialog-body { padding: 22px 24px 24px; }
        .dialog-header { display: flex; align-items: center; gap: 12px; }
        .dialog-header h3 { margin: 0; flex: 1; font-size: 1.15rem; }
        .dialog-close {
          width: 32px;
          height: 32px;
          border: none;
          border-radius: 8px;
          background: none;
          color: var(--on-surface-variant);
          font-size: 1.5rem;
          line-height: 1;
          cursor: pointer;
        }
        .dialog-close:hover { background: var(--color-sunken); color: var(--on-surface); }
        .dialog-close:focus-visible { outline: 2px solid var(--primary); outline-offset: 1px; }
        .dialog-nav {
          display: inline-flex;
          gap: 4px;
          margin: 16px 0 18px;
          padding: 4px;
          border-radius: var(--radius-m);
          background: var(--color-sunken);
        }
        .dialog-nav button {
          padding: 6px 12px;
          border: none;
          border-radius: 9px;
          background: transparent;
          color: var(--on-surface-variant);
          font-size: 0.85rem;
          cursor: pointer;
        }
        .dialog-nav button:hover { color: var(--on-surface); }
        .dialog-nav button.active { background: var(--surface); color: var(--on-surface); box-shadow: var(--shadow-sm); }
        .dialog-nav button:focus-visible { outline: 2px solid var(--primary); outline-offset: 1px; }
        .dialog-panels { display: grid; }
        .topic-panel { grid-area: 1 / 1; visibility: hidden; }
        .topic-panel.active { visibility: visible; }
        .dialog-content { font-size: 0.95rem; line-height: 1.55; }
        .dialog-content p { margin: 0 0 14px; }
        .dialog-content p:last-child { margin-bottom: 0; }
        .dialog-lead { font-size: 1rem; }
        .dialog-note { color: var(--on-surface-variant); }
        .dialog-callout { padding: 12px 14px; border-radius: var(--radius-s); background: var(--primary-light); color: var(--accent-dark); }

        .score-dialog .dialog-steps { list-style: none; counter-reset: step; margin: 0 0 16px; padding: 0; }
        .score-dialog .dialog-steps li {
          counter-increment: step;
          position: relative;
          display: flex;
          flex-direction: column;
          gap: 2px;
          padding: 0 0 14px 40px;
        }
        .dialog-steps li::before {
          content: counter(step);
          position: absolute;
          left: 0;
          top: 0;
          width: 26px;
          height: 26px;
          border-radius: 50%;
          background: var(--primary);
          color: var(--on-primary);
          font-size: 0.8rem;
          font-weight: 700;
          display: grid;
          place-items: center;
        }
        .dialog-steps li:not(:last-child)::after {
          content: '';
          position: absolute;
          left: 12px;
          top: 30px;
          bottom: 4px;
          width: 2px;
          background: var(--primary-light);
        }
        .dialog-steps span { color: var(--on-surface-variant); font-size: 0.9rem; }

        .dialog-compare { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 14px; }
        .compare-col { padding: 12px 14px; border-radius: var(--radius-m); }
        .compare-col.sees { background: var(--color-good-soft); }
        .compare-col.misses { background: var(--color-sunken); }
        .compare-col h4 { margin: 0 0 6px; font-size: 0.88rem; }
        .compare-col.sees h4 { color: var(--color-good); }
        .compare-col ul { margin: 0; padding-left: 18px; font-size: 0.9rem; }
        .score-dialog .compare-col li { margin-bottom: 4px; }

        .score-dialog .run-list { list-style: none; margin: 0 0 16px; padding: 0; display: flex; flex-direction: column; gap: 10px; }
        .score-dialog .run-list li {
          display: grid;
          grid-template-columns: minmax(0, 1fr) 160px 72px;
          margin: 0;
          align-items: center;
          gap: 12px;
          font-size: 0.86rem;
        }
        .run-axis {
          display: grid;
          grid-template-columns: minmax(0, 1fr) 160px 72px;
          gap: 12px;
          margin-bottom: 6px;
          font-size: 0.72rem;
          color: var(--on-surface-variant);
        }
        .run-axis-scale { display: flex; justify-content: space-between; }
        .run-axis-label { text-align: right; white-space: nowrap; }
        .run-label { color: var(--on-surface); }
        .run-track { position: relative; height: 6px; border-radius: 3px; background: var(--color-rule); }
        .run-span { position: absolute; top: 0; bottom: 0; background: var(--color-warn-mark-strong); border-radius: 3px; }
        .run-dot {
          position: absolute;
          top: 50%;
          width: 10px;
          height: 10px;
          margin: -5px 0 0 -5px;
          border-radius: 50%;
          background: var(--color-warn);
          border: 2px solid var(--surface);
        }
        .run-values { white-space: nowrap; text-align: right; color: var(--on-surface-variant); font-variant-numeric: tabular-nums; }

        @media (max-width: 700px) {
          .score-top { flex-direction: column; align-items: flex-start; }
          .score-tiles, .dialog-compare { grid-template-columns: 1fr; }
          .score-dialog .run-list li { grid-template-columns: 1fr 72px; }
          .run-track, .run-axis { display: none; }
        }
      `}</style>
    </section>
  );
};

export default ScoreSummary;
