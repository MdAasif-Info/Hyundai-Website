import { Eye, EyeOff } from 'lucide-react'
import { type SyntheticEvent, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AuthClientError, signup } from '../lib/authClient'
import { fetchMergeGuestSession } from '../lib/searchApi'
import { clearGuestSessionEvents, readGuestResumeSnapshot, readSessionEventLog } from '../lib/sessionEvents'
import type { SessionResumeData } from '../../shared/sessionEvents'

const HYUNDAI_LOGO_URL =
  'https://www.hyundaiusa.com/content/dam/hyundai/us/com/image/general/icons/navigation/hyundai-logo.svg'

type SignupPageProps = Readonly<{
  onAuthResolved: (resumeData: SessionResumeData | null, options?: { expectBootstrapResume?: boolean }) => Promise<void>
}>

const readSignupError = (error: unknown): string => {
  if (!(error instanceof AuthClientError)) {
    return 'Unable to create account right now. Please try again.'
  }
  switch (error.errorCode) {
    case 'AUTH_INVALID_NAME':
      return 'Enter your name to create an account.'
    case 'AUTH_INVALID_EMAIL':
      return 'Enter a valid email address.'
    case 'AUTH_WEAK_PASSWORD':
      return 'Password must be at least 12 characters and include uppercase, lowercase, and a number.'
    case 'AUTH_SIGNUP_FAILED':
      return 'An account with that email already exists.'
    case 'AUTH_INVALID_INPUT':
      return 'All fields are required.'
    default:
      return error.message || 'Sign up failed.'
  }
}

export function SignupPage({ onAuthResolved }: SignupPageProps) {
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [isPasswordVisible, setIsPasswordVisible] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const handleSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSubmitting) return

    setIsSubmitting(true)
    setErrorMessage(null)

    void (async () => {
      try {
        await signup(name, email, password)
        const eventLog = readSessionEventLog()
        const snapshot = readGuestResumeSnapshot()
        let resumeData: SessionResumeData | null = null
        if (eventLog && eventLog.events.length > 0) {
          try {
            resumeData = await fetchMergeGuestSession(eventLog.events, undefined, {
              uiState: snapshot?.uiState ?? null,
              lastActions: snapshot?.lastActions ?? [],
            })
            clearGuestSessionEvents()
          } catch {
            // Non-fatal — proceed without resume data
          }
        }
        await onAuthResolved(resumeData, { expectBootstrapResume: true })
        navigate('/', { replace: true })
      } catch (error) {
        setErrorMessage(readSignupError(error))
      } finally {
        setIsSubmitting(false)
      }
    })()
  }

  return (
    <div className="auth-page">
      <div className="auth-page-card">
        <div className="auth-page-header">
          <img src={HYUNDAI_LOGO_URL} alt="Hyundai" className="auth-page-logo-img" />

          <h1 className="auth-page-title">Create your Hyundai account</h1>
        </div>

        <form className="auth-page-form" onSubmit={handleSubmit}>
          <label className="auth-page-field">
            <span className="auth-page-field-label">Name</span>
            <input
              type="text"
              className="auth-page-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="name"
              autoFocus
              disabled={isSubmitting}
            />
          </label>

          <label className="auth-page-field">
            <span className="auth-page-field-label">Email</span>
            <input
              type="email"
              className="auth-page-input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              disabled={isSubmitting}
            />
          </label>

          <label className="auth-page-field">
            <span className="auth-page-field-label">Password</span>
            <div className="auth-page-password-field">
              <input
                type={isPasswordVisible ? 'text' : 'password'}
                className="auth-page-input auth-page-input--with-toggle"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                disabled={isSubmitting}
              />
              <button
                type="button"
                className="auth-page-password-toggle"
                onClick={() => setIsPasswordVisible((current) => !current)}
                aria-label={isPasswordVisible ? 'Hide password' : 'Show password'}
                aria-pressed={isPasswordVisible}
                disabled={isSubmitting}
              >
                {isPasswordVisible ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            <span className="auth-page-hint">
              At least 12 characters with uppercase, lowercase, and a number.
            </span>
          </label>

          {errorMessage ? <p className="auth-page-error">{errorMessage}</p> : null}

          <button
            type="submit"
            className="auth-page-btn auth-page-btn--primary"
            disabled={isSubmitting}
          >
            {isSubmitting ? 'Creating account…' : 'Sign up'}
          </button>
        </form>

        <p className="auth-page-footer">
          Already have an account?{' '}
          <Link to="/login" className="auth-page-link">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  )
}
