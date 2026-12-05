import React from 'react';

// Marks content the model wrote (the Carbon for AI idea, in Paper and Ink): a
// small outlined "AI" tag next to the heading. Screen readers hear it as
// "written by the AI model" rather than the letters.
const AiLabel: React.FC = () => (
  <span className="ai-label" title="Written by the local AI model">
    <span aria-hidden="true">AI</span>
    <span className="sr-only">, written by the AI model</span>
  </span>
);

export default AiLabel;
