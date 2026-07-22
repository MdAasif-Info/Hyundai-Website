import type { SessionResumeData } from '../../shared/sessionEvents'

interface ResumePromptProps {
  resumeData: SessionResumeData
  onContinue: () => void
  onNewChat: () => void
}

export const ResumePrompt = ({ resumeData, onContinue, onNewChat }: ResumePromptProps) => {
  if (!resumeData.withinTtl) return null

  return (
    <div className="resume-prompt" role="region" aria-label="Resume previous session">
      <p className="resume-prompt-text">
        {resumeData.summary}
        {' '}
        Would you like to continue looking for that, or is there something else in mind?
      </p>
      <div className="resume-prompt-actions">
        <button
          className="resume-prompt-btn resume-prompt-btn-continue"
          onClick={onContinue}
          type="button"
        >
          Continue looking
        </button>
        <button
          className="resume-prompt-btn resume-prompt-btn-new"
          onClick={onNewChat}
          type="button"
        >
          New chat
        </button>
      </div>
    </div>
  )
}
