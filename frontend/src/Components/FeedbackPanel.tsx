import React, { useEffect, useRef } from 'react';
import type { Annotation, ResumeLine } from '../types';
import { TYPE_LABELS } from '../types';
import { scrollWithin } from './scrollWithin';
import FeedbackDetails from './FeedbackDetails';
import AiLabel from './AiLabel';

interface FeedbackPanelProps {
  annotations: Annotation[];
  lines: ResumeLine[];
  visibleTypes: Set<string>;
  onToggleType: (type: string) => void;
  activeLineId: number | null;
  onSelectLine: (lineId: number) => void;
  unplacedLineIds: number[];
}

// Most actionable first, so the filter row reads in priority order.
const FILTER_ORDER = ['improvement', 'missing', 'match'];

// A compact list of every suggestion. The full feedback opens in a popover on
// the resume itself; only lines that couldn't be found on the page expand here,
// because they have no highlight to open a popover from.
const FeedbackPanel: React.FC<FeedbackPanelProps> = ({
  annotations,
  lines,
  visibleTypes,
  onToggleType,
  activeLineId,
  onSelectLine,
  unplacedLineIds,
}) => {
  const listRef = useRef<HTMLDivElement>(null);
  const textById = new Map(lines.map((line) => [line.id, line.text]));
  const unplaced = new Set(unplacedLineIds);

  const counts = FILTER_ORDER.map((type) => ({
    type,
    count: annotations.filter((anno) => anno.type === type).length,
  }));
  const shown = [...annotations]
    .filter((anno) => visibleTypes.has(anno.type))
    .sort((a, b) => a.line_id - b.line_id);

  // Keep the selected card in view when it was picked on the document.
  useEffect(() => {
    if (activeLineId === null) return;
    const card = listRef.current?.querySelector(`[data-card-line="${activeLineId}"]`);
    scrollWithin(listRef.current, card, 'nearest');
  }, [activeLineId]);

  return (
    <aside className="feedback-panel" aria-label="Line-by-line feedback">
      <div className="panel-header">
        <h3>Line feedback<AiLabel /></h3>
        <span className="panel-count">{annotations.length}</span>
      </div>

      <div className="panel-filters" role="group" aria-label="Show feedback types">
        {counts.map(({ type, count }) => (
          <button
            key={type}
            type="button"
            className={`filter-chip type-${type} ${visibleTypes.has(type) ? 'on' : ''}`}
            aria-pressed={visibleTypes.has(type)}
            onClick={() => onToggleType(type)}
            disabled={count === 0}
          >
            <span className="chip-dot" />
            {TYPE_LABELS[type]}
            <span className="chip-count">{count}</span>
          </button>
        ))}
      </div>

      <div className="panel-list" ref={listRef}>
        {shown.length === 0 && (
          <p className="panel-empty">
            {annotations.length === 0
              ? 'No line-by-line feedback for this resume.'
              : 'All feedback types are hidden. Turn one on above.'}
          </p>
        )}
        {shown.length > 0 && <p className="panel-hint">Click a highlight or a card to see the full feedback.</p>}
        {shown.map((anno) => {
          const active = anno.line_id === activeLineId;
          const offPage = unplaced.has(anno.line_id);
          return (
            <div
              key={anno.line_id}
              data-card-line={anno.line_id}
              className={`feedback-card type-${anno.type} ${active ? 'active' : ''}`}
              role="button"
              tabIndex={0}
              aria-pressed={active}
              onClick={() => onSelectLine(anno.line_id)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  onSelectLine(anno.line_id);
                }
              }}
            >
              <div className="card-type">
                <span className="chip-dot" />
                {TYPE_LABELS[anno.type] ?? anno.type}
                {anno.improved_text && <span className="card-tag">Rewrite</span>}
                {offPage && (
                  <span className="card-unplaced" title="This line couldn't be found on the PDF page">
                    not on page
                  </span>
                )}
              </div>
              <blockquote className="card-quote">{textById.get(anno.line_id) ?? ''}</blockquote>
              {active && offPage ? (
                <FeedbackDetails key={anno.line_id} annotation={anno} />
              ) : (
                <p className="card-feedback">{anno.feedback}</p>
              )}
            </div>
          );
        })}
      </div>
    </aside>
  );
};

export default FeedbackPanel;
