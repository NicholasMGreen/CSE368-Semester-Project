import React, { useState } from 'react';
import type { Annotation } from '../types';
import AiLabel from './AiLabel';

// The feedback text and suggested rewrite for one line. Shared by the popover on
// the resume and by the panel card for a line that couldn't be placed on the page.
const FeedbackDetails: React.FC<{ annotation: Annotation }> = ({ annotation }) => {
  const [copied, setCopied] = useState(false);

  const copyRewrite = async () => {
    if (!annotation.improved_text) return;
    try {
      await navigator.clipboard.writeText(annotation.improved_text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard access can be refused; the text is still selectable.
    }
  };

  return (
    <>
      <p className="details-feedback">{annotation.feedback}</p>
      {annotation.improved_text && (
        <div className="details-rewrite">
          <div className="rewrite-header">
            <span>Suggested rewrite<AiLabel /></span>
            <button
              type="button"
              className="copy-button"
              onClick={(event) => {
                event.stopPropagation();
                copyRewrite();
              }}
            >
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <p>{annotation.improved_text}</p>
        </div>
      )}
    </>
  );
};

export default FeedbackDetails;
