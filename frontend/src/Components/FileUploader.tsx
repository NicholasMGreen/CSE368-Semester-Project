import React, { useId, useRef, useState } from 'react';
import { Icon } from './icons';

interface FileUploaderProps {
  // The file the page is holding. The box shows this instead of tracking its own
  // copy: it used to reset to "Click to upload" after "Back to editor" while the
  // page still held the old file, so Submit silently sent the previous resume.
  file: File | null;
  onFileSelect: (file: File | null) => void;
  // What is being uploaded, e.g. "your resume". Used in the prompt and labels.
  label?: string;
  // One line under the prompt, e.g. why PDF works best.
  hint?: string;
  // Lets the page point its own error message at this control.
  describedBy?: string;
  invalid?: boolean;
}

const ACCEPTED = ['.pdf', '.docx', '.txt'];

const formatSize = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

const extensionOf = (name: string) => name.slice(name.lastIndexOf('.')).toLowerCase();

const FileUploader: React.FC<FileUploaderProps> = ({
  file,
  onFileSelect,
  label = 'your resume',
  hint,
  describedBy,
  invalid,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [typeError, setTypeError] = useState('');
  const errorId = useId();

  const accept = (chosen: File | undefined) => {
    if (!chosen) return;
    if (!ACCEPTED.includes(extensionOf(chosen.name))) {
      setTypeError(`${chosen.name} isn't a PDF, DOCX, or TXT file. Choose one of those.`);
      return;
    }
    setTypeError('');
    onFileSelect(chosen);
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    // Cancelling the file picker keeps the current file; only Remove clears it.
    accept(event.target.files?.[0]);
    // Reset so choosing the same file again still fires a change.
    event.target.value = '';
  };

  const openPicker = () => fileInputRef.current?.click();

  const onDrop = (event: React.DragEvent) => {
    event.preventDefault();
    setDragging(false);
    accept(event.dataTransfer.files?.[0]);
  };

  const describe = [describedBy, typeError ? errorId : ''].filter(Boolean).join(' ') || undefined;

  return (
    <div className="uploader">
      <input
        type="file"
        accept={ACCEPTED.join(',')}
        onChange={handleFileChange}
        ref={fileInputRef}
        tabIndex={-1}
        aria-hidden="true"
        style={{ display: 'none' }}
      />

      {file ? (
        <div className="file-chip">
          <span className="file-chip-icon">
            <Icon name="file" size={22} />
          </span>
          <span className="file-chip-text">
            <span className="file-chip-name">{file.name}</span>
            <span className="file-chip-meta">
              {extensionOf(file.name).slice(1).toUpperCase()} · {formatSize(file.size)}
            </span>
          </span>
          <button type="button" className="link-button" onClick={openPicker} aria-describedby={describe}>
            Replace
          </button>
          <button
            type="button"
            className="icon-button"
            onClick={() => onFileSelect(null)}
            aria-label={`Remove ${file.name}`}
          >
            <Icon name="x" size={18} />
          </button>
        </div>
      ) : (
        <button
          type="button"
          className={`dropzone ${dragging ? 'dragging' : ''} ${invalid ? 'invalid' : ''}`}
          onClick={openPicker}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          aria-describedby={describe}
        >
          <span className="dropzone-icon">
            <Icon name="upload" size={22} />
          </span>
          <span className="dropzone-title">
            Drop {label} here, or <span className="dropzone-browse">browse</span>
          </span>
          <span className="dropzone-hint">{hint ?? 'PDF, DOCX, or TXT'}</span>
        </button>
      )}

      {typeError && (
        <p className="field-error" id={errorId} role="alert">
          <Icon name="alert" size={16} />
          {typeError}
        </p>
      )}
    </div>
  );
};

export default FileUploader;
