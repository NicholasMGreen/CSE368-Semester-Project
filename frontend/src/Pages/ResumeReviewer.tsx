import React, { useRef, useState } from 'react';
import FileUploader from '../Components/FileUploader';
import FeedbackDisplay from '../Components/FeedbackDisplay';
import LoadingScreen from '../Components/LoadingScreen';
import { Icon } from '../Components/icons';
import type { AnalysisResults } from '../Components/FeedbackDisplay';

interface ResumeReviewerProps {
  // Lets the app header know when results are on screen (for "New review").
  onResultsChange?: (showing: boolean) => void;
}

type Mode = 'file' | 'text';
type Errors = { resume?: string; job?: string; submit?: string };

const SECTIONS = ['Experience', 'Projects', 'Skills', 'Education'];

const wordCount = (text: string) => (text.trim() ? text.trim().split(/\s+/).length : 0);

// The submit page, in the Paper and Ink design system. Resume first (most
// people have a PDF, and only an uploaded PDF gets the highlighted resume view),
// then the job post as plain pasted text. Problems are shown next to the field
// they belong to, never in a browser alert.
const ResumeReviewer: React.FC<ResumeReviewerProps> = ({ onResultsChange }) => {
  const [resumeMode, setResumeMode] = useState<Mode>('file');
  const [jobMode, setJobMode] = useState<Mode>('text');
  const [resumeFile, setResumeFile] = useState<File | null>(null);
  const [resumeText, setResumeText] = useState('');
  const [jobFile, setJobFile] = useState<File | null>(null);
  const [jobText, setJobText] = useState('');
  // Which parts of the resume the user wants rewritten. Sending these as a hint
  // keeps the suggestions focused on the sections they care about.
  const [focusSections, setFocusSections] = useState<string[]>(['Experience', 'Projects', 'Skills']);
  const [errors, setErrors] = useState<Errors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [analysisResults, setAnalysisResults] = useState<AnalysisResults | null>(null);
  const resumeRef = useRef<HTMLElement>(null);
  const jobRef = useRef<HTMLElement>(null);

  const resumeReady = resumeMode === 'file' ? !!resumeFile : resumeText.trim().length > 0;
  const jobReady = jobMode === 'file' ? !!jobFile : jobText.trim().length > 0;

  const clearError = (key: keyof Errors) => setErrors((current) => ({ ...current, [key]: undefined, submit: undefined }));

  const toggleFocusSection = (section: string) =>
    setFocusSections((current) =>
      current.includes(section) ? current.filter((item) => item !== section) : [...current, section],
    );

  const handleSubmit = async () => {
    const found: Errors = {};
    if (!resumeReady) {
      found.resume = resumeMode === 'file' ? 'Add your resume file to continue.' : 'Paste your resume to continue.';
    }
    if (!jobReady) {
      found.job = jobMode === 'file' ? 'Add the job description file to continue.' : 'Paste the job description to continue.';
    }
    if (found.resume || found.job) {
      setErrors(found);
      // Take the user to the first thing that needs fixing.
      const target = found.resume ? resumeRef.current : jobRef.current;
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      target?.querySelector<HTMLElement>('textarea, .dropzone, .file-chip button')?.focus({ preventScroll: true });
      return;
    }

    const formData = new FormData();
    if (jobMode === 'text') formData.append('job_description', jobText);
    else formData.append('job_description_file', jobFile!);
    if (resumeMode === 'text') formData.append('resume_text', resumeText);
    else formData.append('resume_file', resumeFile!);
    formData.append('focus_sections', focusSections.join(','));

    setErrors({});
    setIsSubmitting(true);
    try {
      const response = await fetch('http://localhost:8000/analyze', { method: 'POST', body: formData });
      if (!response.ok) {
        // The backend explains setup problems in `detail`. Show that instead of a
        // generic message so the user knows what to fix.
        const problem = await response.json().catch(() => null);
        throw new Error(problem?.detail || `The server returned ${response.status}.`);
      }
      const data = await response.json();
      setAnalysisResults({
        ...data,
        originalText: data.extracted_resume_text || resumeText,
        // Keep the uploaded file so the Resume tab can show the real PDF pages.
        sourceFile: resumeMode === 'file' ? resumeFile : null,
      });
      onResultsChange?.(true);
      window.scrollTo({ top: 0 });
    } catch (error) {
      console.error('Error submitting resume:', error);
      // A network failure means the backend isn't reachable at all, which is a
      // different fix from a request the backend rejected.
      const reason =
        error instanceof TypeError
          ? "Couldn't reach the backend on localhost:8000. Start it, then try again."
          : error instanceof Error
            ? error.message
            : String(error);
      setErrors({ submit: reason });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleBack = () => {
    setAnalysisResults(null);
    onResultsChange?.(false);
  };

  if (analysisResults) {
    return (
      <FeedbackDisplay results={analysisResults} resumeText={analysisResults.originalText ?? ''} onBack={handleBack} />
    );
  }

  const resumeWords = wordCount(resumeText);
  const jobWords = wordCount(jobText);

  return (
    <>
      <LoadingScreen isVisible={isSubmitting} />
      <div className="submit-page">
        <header className="submit-intro">
          <p className="eyebrow">Resume review</p>
          <h1>See how your resume reads to this job</h1>
          <p className="submit-lead">
            Add your resume and the job post. A local AI model compares them and marks up your resume, line by line.
          </p>
        </header>

        <div className="submit-grid">
          <div className="submit-steps">
            <section className="card step" ref={resumeRef} aria-labelledby="step-resume">
              <div className="step-header">
                <span className="step-number" aria-hidden="true">1</span>
                <div className="step-heading">
                  <h2 id="step-resume">Your resume</h2>
                  <p>A PDF works best: you&apos;ll see the suggestions on your actual layout.</p>
                </div>
              </div>

              {resumeMode === 'file' ? (
                <FileUploader
                  file={resumeFile}
                  onFileSelect={(file) => {
                    setResumeFile(file);
                    clearError('resume');
                  }}
                  label="your resume"
                  hint="PDF, DOCX, or TXT"
                  invalid={!!errors.resume}
                  describedBy={errors.resume ? 'resume-error' : undefined}
                />
              ) : (
                <>
                  <label className="sr-only" htmlFor="resume-text">Resume text</label>
                  <textarea
                    id="resume-text"
                    className="textarea"
                    rows={10}
                    value={resumeText}
                    onChange={(event) => {
                      setResumeText(event.target.value);
                      clearError('resume');
                    }}
                    placeholder="Paste your resume here. One line per bullet works best."
                    aria-invalid={!!errors.resume}
                    aria-describedby={errors.resume ? 'resume-error' : 'resume-help'}
                  />
                  <p className="field-help" id="resume-help">
                    <span>Formatting doesn&apos;t matter.</span>
                    <span>{resumeWords} {resumeWords === 1 ? 'word' : 'words'}</span>
                  </p>
                </>
              )}
              {errors.resume && (
                <p className="field-error" id="resume-error" role="alert">
                  <Icon name="alert" size={16} />
                  {errors.resume}
                </p>
              )}
              <button
                type="button"
                className="link-button step-switch"
                onClick={() => {
                  setResumeMode(resumeMode === 'file' ? 'text' : 'file');
                  clearError('resume');
                }}
              >
                {resumeMode === 'file' ? 'Paste text instead' : 'Upload a file instead'}
              </button>
            </section>

            <section className="card step" ref={jobRef} aria-labelledby="step-job">
              <div className="step-header">
                <span className="step-number" aria-hidden="true">2</span>
                <div className="step-heading">
                  <h2 id="step-job">The job</h2>
                  <p>Copy the whole post from the job site, requirements included.</p>
                </div>
              </div>

              {jobMode === 'text' ? (
                <>
                  <label className="sr-only" htmlFor="job-text">Job description</label>
                  <textarea
                    id="job-text"
                    className="textarea"
                    rows={8}
                    value={jobText}
                    onChange={(event) => {
                      setJobText(event.target.value);
                      clearError('job');
                    }}
                    placeholder="Paste the job description here."
                    aria-invalid={!!errors.job}
                    aria-describedby={errors.job ? 'job-error' : 'job-help'}
                  />
                  <p className="field-help" id="job-help">
                    <span>Formatting doesn&apos;t matter.</span>
                    <span>{jobWords} {jobWords === 1 ? 'word' : 'words'}</span>
                  </p>
                </>
              ) : (
                <FileUploader
                  file={jobFile}
                  onFileSelect={(file) => {
                    setJobFile(file);
                    clearError('job');
                  }}
                  label="the job description"
                  invalid={!!errors.job}
                  describedBy={errors.job ? 'job-error' : undefined}
                />
              )}
              {errors.job && (
                <p className="field-error" id="job-error" role="alert">
                  <Icon name="alert" size={16} />
                  {errors.job}
                </p>
              )}
              <button
                type="button"
                className="link-button step-switch"
                onClick={() => {
                  setJobMode(jobMode === 'text' ? 'file' : 'text');
                  clearError('job');
                }}
              >
                {jobMode === 'text' ? 'Upload a file instead' : 'Paste text instead'}
              </button>
            </section>

            <section className="step step-plain" aria-labelledby="step-focus">
              <h2 id="step-focus" className="focus-title">
                Focus suggestions on <span className="optional">Optional</span>
              </h2>
              <div className="chip-group" role="group" aria-labelledby="step-focus">
                {SECTIONS.map((section) => {
                  const on = focusSections.includes(section);
                  return (
                    <button
                      key={section}
                      type="button"
                      className="chip"
                      aria-pressed={on}
                      onClick={() => toggleFocusSection(section)}
                    >
                      {on && <Icon name="check" size={16} />}
                      {section}
                    </button>
                  );
                })}
              </div>
            </section>
          </div>

          <aside className="card submit-aside" aria-label="Review summary">
            <h2 className="aside-title">What you&apos;ll get</h2>
            <ul className="aside-list">
              <li><Icon name="gauge" size={18} />A match score, with how it&apos;s made</li>
              <li><Icon name="tags" size={18} />Skills you match and the ones you&apos;re missing</li>
              <li><Icon name="pen" size={18} />Suggestions marked on your resume, line by line</li>
            </ul>

            <ul className="readiness" aria-label="Ready to review">
              <li className={resumeReady ? 'done' : ''}>
                <Icon name={resumeReady ? 'check' : 'circle'} size={16} />
                {resumeReady ? 'Resume added' : 'Add your resume'}
              </li>
              <li className={jobReady ? 'done' : ''}>
                <Icon name={jobReady ? 'check' : 'circle'} size={16} />
                {jobReady ? 'Job description added' : 'Add the job description'}
              </li>
            </ul>

            {errors.submit && (
              <div className="banner banner-error" role="alert">
                <Icon name="alert" size={18} />
                <span>
                  <strong>Couldn&apos;t review the resume.</strong> {errors.submit}
                </span>
              </div>
            )}

            <button
              type="button"
              className="button button-primary button-block"
              onClick={handleSubmit}
              aria-busy={isSubmitting}
            >
              {isSubmitting ? 'Reviewing…' : 'Review my resume'}
            </button>
            <p className="aside-privacy">
              <Icon name="lock" size={16} />
              Runs on this computer. Your resume never leaves it.
            </p>
          </aside>
        </div>
      </div>

      <style>{`
        .submit-page { width: 100%; max-width: 1040px; margin: 0 auto; text-align: left; }
        .submit-intro { max-width: 640px; margin: var(--space-6) 0 var(--space-8); }
        .submit-intro h1 { margin: 0 0 var(--space-3); font-size: var(--text-3xl); line-height: 1.15; }
        .submit-lead { margin: 0; font-size: var(--text-lg); color: var(--color-ink-muted); }

        .submit-grid {
          display: grid;
          grid-template-columns: minmax(0, 1fr) 300px;
          gap: var(--space-8);
          align-items: start;
        }
        .submit-steps { display: flex; flex-direction: column; gap: var(--space-5); }
        .step { padding: var(--space-6); }
        .step-plain { padding: var(--space-2) var(--space-1) 0; }
        .step-header { display: flex; gap: var(--space-4); margin-bottom: var(--space-5); }
        .step-number {
          display: grid;
          place-items: center;
          width: 30px;
          height: 30px;
          flex-shrink: 0;
          border-radius: 50%;
          background: var(--color-accent);
          color: var(--color-on-accent);
          font: 600 var(--text-sm)/1 var(--font-sans);
        }
        .step-heading h2 { margin: 2px 0 var(--space-1); font-size: var(--text-xl); }
        .step-heading p { margin: 0; font-size: var(--text-sm); color: var(--color-ink-muted); }
        .step-switch { margin-top: var(--space-3); margin-left: calc(var(--space-1) * -1); }

        .focus-title {
          display: flex;
          align-items: baseline;
          gap: var(--space-2);
          margin: 0 0 var(--space-3);
          font: 600 var(--text-base)/1.3 var(--font-sans);
          letter-spacing: 0;
        }
        .optional { font-weight: 400; font-size: var(--text-sm); color: var(--color-ink-subtle); }

        .submit-aside {
          position: sticky;
          top: 84px;
          display: flex;
          flex-direction: column;
          gap: var(--space-5);
          padding: var(--space-6);
        }
        .aside-title { margin: 0; font-size: var(--text-xl); }
        .aside-list, .readiness { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--space-3); }
        .aside-list li { display: flex; gap: var(--space-3); font-size: var(--text-sm); color: var(--color-ink-muted); line-height: 1.45; }
        .aside-list svg { flex-shrink: 0; color: var(--color-accent); margin-top: 1px; }
        .readiness { padding-top: var(--space-5); border-top: 1px solid var(--color-rule); gap: var(--space-2); }
        .readiness li { display: flex; align-items: center; gap: var(--space-2); font-size: var(--text-sm); color: var(--color-ink-subtle); }
        .readiness li.done { color: var(--color-good); font-weight: 500; }
        .aside-privacy {
          display: flex;
          gap: var(--space-2);
          margin: calc(var(--space-2) * -1) 0 0;
          font-size: var(--text-xs);
          line-height: 1.5;
          color: var(--color-ink-subtle);
        }
        .aside-privacy svg { flex-shrink: 0; }

        .sr-only {
          position: absolute;
          width: 1px;
          height: 1px;
          padding: 0;
          margin: -1px;
          overflow: hidden;
          clip: rect(0, 0, 0, 0);
          white-space: nowrap;
          border: 0;
        }

        @media (max-width: 880px) {
          .submit-grid { grid-template-columns: 1fr; }
          .submit-aside { position: static; }
          .submit-intro h1 { font-size: var(--text-2xl); }
        }
      `}</style>
    </>
  );
};

export default ResumeReviewer;
