import React, { useEffect, useRef, useState } from 'react';
import type { Annotation, ResumeLine } from '../types';
import { TYPE_LABELS } from '../types';
import { scrollWithin } from './scrollWithin';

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
  const [copiedLine, setCopiedLine] = useState<number | null>(null);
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

  const copyRewrite = async (lineId: number, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedLine(lineId);
      window.setTimeout(() => setCopiedLine((current) => (current === lineId ? null : current)), 1500);
    } catch {
      // Clipboard access can be refused; the text is still selectable.
    }
  };

  return (
    <aside className="feedback-panel" aria-label="Line-by-line feedback">
      <div className="panel-header">
        <h3>Line feedback</h3>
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
        {shown.map((anno) => {
          const active = anno.line_id === activeLineId;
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
                {unplaced.has(anno.line_id) && (
                  <span className="card-unplaced" title="This line couldn't be found on the PDF page">
                    not on page
                  </span>
                )}
              </div>
              <blockquote className="card-quote">{textById.get(anno.line_id) ?? ''}</blockquote>
              <p className="card-feedback">{anno.feedback}</p>
              {anno.improved_text && (
                <div className="card-rewrite">
                  <div className="rewrite-header">
                    <span>Suggested rewrite</span>
                    <button
                      type="button"
                      className="copy-button"
                      onClick={(event) => {
                        event.stopPropagation();
                        copyRewrite(anno.line_id, anno.improved_text!);
                      }}
                    >
                      {copiedLine === anno.line_id ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <p>{anno.improved_text}</p>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </aside>
  );
};

export default FeedbackPanel;
