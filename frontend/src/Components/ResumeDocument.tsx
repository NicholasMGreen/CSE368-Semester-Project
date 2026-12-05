import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { Annotation, ResumeLine } from '../types';
import { TYPE_LABELS } from '../types';
import { locateLines, type HighlightRect, type PositionedItem } from './resumeMatching';
import { scrollWithin } from './scrollWithin';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

interface ResumeDocumentProps {
  file: File | null;
  lines: ResumeLine[];
  annotations: Annotation[];
  visibleTypes: Set<string>;
  activeLineId: number | null;
  onSelectLine: (lineId: number) => void;
  // Reports which annotated lines could not be placed on the page, so the
  // feedback panel can say so instead of pointing at nothing.
  onUnplaced: (lineIds: number[]) => void;
}

interface RenderedPage {
  imageUrl: string;
  width: number;
  height: number;
  highlights: { lineId: number; rects: HighlightRect[] }[];
}

const isPdf = (file: File | null) =>
  !!file && (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf'));

// Widest a page is drawn, in CSS pixels. Letter paper at 100% is 816px.
const MAX_PAGE_WIDTH = 816;
const PAGE_GUTTER = 64;

const ResumeDocument: React.FC<ResumeDocumentProps> = (props) => {
  const { file, lines, annotations, activeLineId } = props;
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [pages, setPages] = useState<RenderedPage[] | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'fallback'>(
    isPdf(file) ? 'loading' : 'fallback',
  );
  const [fallbackReason, setFallbackReason] = useState('');

  const annotationByLine = useMemo(() => {
    const map = new Map<number, Annotation>();
    annotations.forEach((anno) => map.set(anno.line_id, anno));
    return map;
  }, [annotations]);

  // Track the available width so pages fill the space without overflowing.
  // Rounded so tiny layout shifts don't trigger a re-render of the PDF.
  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      setWidth(Math.round(entry.contentRect.width / 40) * 40);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Render the PDF pages and work out where each reviewed line sits.
  useEffect(() => {
    if (!isPdf(file) || !width || !file) return;
    let cancelled = false;
    const urls: string[] = [];

    (async () => {
      try {
        const data = new Uint8Array(await file.arrayBuffer());
        const pdf = await pdfjsLib.getDocument({ data }).promise;
        const wanted = lines.filter((line) => annotationByLine.has(line.id));
        const placed = new Set<number>();
        const rendered: RenderedPage[] = [];
        let pageHasText = false;

        for (let number = 1; number <= pdf.numPages; number += 1) {
          const page = await pdf.getPage(number);
          const base = page.getViewport({ scale: 1 });
          const cssWidth = Math.min(MAX_PAGE_WIDTH, width - PAGE_GUTTER);
          const viewport = page.getViewport({ scale: cssWidth / base.width });

          // Draw at device resolution so text stays sharp on retina screens.
          const ratio = window.devicePixelRatio || 1;
          const canvas = document.createElement('canvas');
          canvas.width = Math.floor(viewport.width * ratio);
          canvas.height = Math.floor(viewport.height * ratio);
          await page.render({
            canvas,
            canvasContext: canvas.getContext('2d')!,
            viewport,
            transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0],
          }).promise;
          const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve));
          if (!blob) throw new Error('Could not draw the PDF page.');
          const imageUrl = URL.createObjectURL(blob);
          urls.push(imageUrl);

          const content = await page.getTextContent();
          const items: PositionedItem[] = [];
          for (const item of content.items) {
            if (!('str' in item) || !item.str.trim()) continue;
            const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
            const fontHeight = Math.hypot(tx[2], tx[3]);
            items.push({
              text: item.str,
              left: tx[4],
              top: tx[5] - fontHeight,
              width: item.width * viewport.scale,
              height: fontHeight,
            });
          }
          if (items.length) pageHasText = true;

          const located = locateLines(items, wanted.filter((line) => !placed.has(line.id)));
          located.forEach((_, lineId) => placed.add(lineId));
          rendered.push({
            imageUrl,
            width: viewport.width,
            height: viewport.height,
            highlights: [...located].map(([lineId, rects]) => ({ lineId, rects })),
          });
        }
        if (cancelled) return;

        // A scanned PDF has no text layer, so nothing can be highlighted on it.
        // Show the formatted text view instead, where every line is clickable.
        if (!pageHasText || (wanted.length > 0 && placed.size === 0)) {
          setFallbackReason(
            pageHasText
              ? "The highlights couldn't be matched to this PDF's text, so it's shown as formatted text."
              : 'This PDF is a scanned image, so the resume is shown as the text read from it.',
          );
          setStatus('fallback');
          props.onUnplaced([]);
          return;
        }
        setPages(rendered);
        setStatus('ready');
        props.onUnplaced(wanted.filter((line) => !placed.has(line.id)).map((line) => line.id));
      } catch (error) {
        console.error('Could not render the resume PDF:', error);
        if (!cancelled) {
          setFallbackReason("The PDF couldn't be displayed, so the resume is shown as formatted text.");
          setStatus('fallback');
          props.onUnplaced([]);
        }
      }
    })();

    return () => {
      cancelled = true;
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
    // props callbacks are stable enough here; re-running on them would re-render the PDF.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file, width, lines, annotationByLine]);

  // Bring the selected line into view when it's picked from the feedback panel.
  useEffect(() => {
    if (activeLineId === null) return;
    const target = containerRef.current?.querySelector(`[data-line-id="${activeLineId}"]`);
    scrollWithin(containerRef.current, target, 'center');
  }, [activeLineId, status]);

  const highlightProps = (lineId: number) => {
    const anno = annotationByLine.get(lineId);
    const visible = !!anno && props.visibleTypes.has(anno.type);
    return {
      visible,
      className: [
        'doc-highlight',
        anno ? `type-${anno.type}` : '',
        lineId === activeLineId ? 'active' : '',
      ].join(' '),
      title: anno ? `${TYPE_LABELS[anno.type] ?? anno.type}: click to see the feedback` : undefined,
      onSelect: () => props.onSelectLine(lineId),
    };
  };

  const onKey = (event: React.KeyboardEvent, select: () => void) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      select();
    }
  };

  return (
    <div className="doc-canvas" ref={containerRef}>
      {status === 'loading' && <div className="doc-status">Rendering your resume…</div>}

      {status === 'ready' &&
        pages?.map((page, index) => (
          <div
            key={index}
            className="doc-page"
            style={{ width: page.width, height: page.height }}
          >
            <img src={page.imageUrl} alt={`Resume page ${index + 1}`} draggable={false} />
            {page.highlights.map(({ lineId, rects }) => {
              const hl = highlightProps(lineId);
              if (!hl.visible) return null;
              return rects.map((rect, rectIndex) => (
                <div
                  key={`${lineId}-${rectIndex}`}
                  data-line-id={rectIndex === 0 ? lineId : undefined}
                  className={hl.className}
                  title={hl.title}
                  role="button"
                  tabIndex={rectIndex === 0 ? 0 : -1}
                  aria-label={hl.title}
                  onClick={hl.onSelect}
                  onKeyDown={(event) => onKey(event, hl.onSelect)}
                  style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }}
                />
              ));
            })}
          </div>
        ))}

      {status === 'fallback' && (
        <>
          {fallbackReason && <div className="doc-notice">{fallbackReason}</div>}
          <TextSheet lines={lines} highlightProps={highlightProps} onKey={onKey} />
        </>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Formatted text view, for typed resumes, DOCX/TXT uploads and scanned PDFs.
// The backend only sends plain lines, so the layout is inferred from what the
// lines look like: name first, contact details, CAPS headings, dated job titles.
// ---------------------------------------------------------------------------

type LineKind = 'name' | 'contact' | 'heading' | 'role' | 'bullet' | 'body';

const BULLET_SECTIONS = /experience|projects|employment|work|leadership|activities/i;
const DATED = /\(\s*\d{4}.*\)\s*$|\b\d{4}\s*[-–]\s*(\d{4}|present)\b/i;

function classify(lines: ResumeLine[]): LineKind[] {
  let section = '';
  return lines.map((line, index) => {
    const text = line.text;
    if (index === 0) return 'name';
    if (/@|\(\d{3}\)\s*\d{3}-\d{4}|linkedin\.com|github\.com/i.test(text) && text.length < 120) {
      return 'contact';
    }
    if (text === text.toUpperCase() && /[A-Z]/.test(text) && text.split(/\s+/).length <= 4) {
      section = text;
      return 'heading';
    }
    if (DATED.test(text) && text.length < 100) return 'role';
    if (BULLET_SECTIONS.test(section)) {
      // Project titles look like "Name - description" or "Name (2024)".
      if (/^[A-Z][\w\s]+(\s[-–]\s|\s\(\d{4}\)$)/.test(text) && text.length < 80) return 'role';
      return 'bullet';
    }
    return 'body';
  });
}

interface TextSheetProps {
  lines: ResumeLine[];
  highlightProps: (lineId: number) => {
    visible: boolean;
    className: string;
    title?: string;
    onSelect: () => void;
  };
  onKey: (event: React.KeyboardEvent, select: () => void) => void;
}

const TextSheet: React.FC<TextSheetProps> = ({ lines, highlightProps, onKey }) => {
  const kinds = useMemo(() => classify(lines), [lines]);
  if (!lines.length) {
    return <div className="doc-page sheet"><p className="sheet-empty">No resume text available.</p></div>;
  }
  return (
    <div className="doc-page sheet">
      {lines.map((line, index) => {
        const hl = highlightProps(line.id);
        const kind = kinds[index];
        const content = <span className={hl.visible ? hl.className : undefined}>{line.text}</span>;
        const interactive = hl.visible
          ? {
              role: 'button',
              tabIndex: 0,
              title: hl.title,
              'aria-label': hl.title,
              'data-line-id': line.id,
              onClick: hl.onSelect,
              onKeyDown: (event: React.KeyboardEvent) => onKey(event, hl.onSelect),
            }
          : {};
        return (
          <div key={line.id} className={`sheet-line sheet-${kind}`} {...interactive}>
            {content}
          </div>
        );
      })}
    </div>
  );
};

export default ResumeDocument;
