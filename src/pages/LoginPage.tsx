import { Eye, EyeOff } from 'lucide-react'
import { type SyntheticEvent, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AuthClientError, login } from '../lib/authClient'
import { fetchMergeGuestSession } from '../lib/searchApi'
import { clearGuestSessionEvents, readGuestResumeSnapshot, readSessionEventLog } from '../lib/sessionEvents'
import type { SessionResumeData } from '../../shared/sessionEvents'

const HYUNDAI_LOGO_URL =
  'https://www.hyundaiusa.com/content/dam/hyundai/us/com/image/general/icons/navigation/hyundai-logo.svg'

type LoginPageProps = Readonly<{
  onAuthResolved: (resumeData: SessionResumeData | null, options?: { expectBootstrapResume?: boolean }) => Promise<void>
}>

const readLoginError = (error: unknown): string => {
  if (!(error instanceof AuthClientError)) {
    return 'Unable to sign in right now. Please try again.'
  }
  switch (error.errorCode) {
    case 'AUTH_INVALID_CREDENTIALS':
      return 'Invalid email or password.'
    case 'AUTH_INVALID_EMAIL':
      return 'Enter a valid email address.'
    case 'AUTH_INVALID_INPUT':
      return 'Email and password are required.'
    default:
      return error.message || 'Sign in failed.'
  }
}

export function LoginPage({ onAuthResolved }: LoginPageProps) {
  const navigate = useNavigate()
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
        await login(email, password)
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
        setErrorMessage(readLoginError(error))
      } finally {
        setIsSubmitting(false)
      }
    })()
  }

  const handleGuestContinue = async () => {
    if (isSubmitting) return
    setIsSubmitting(true)
    try {
      // Guest continues as-is — no merge needed
      await onAuthResolved(null)
      navigate('/', { replace: true })
    } catch {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-page-card">
        <div className="auth-page-header">
          <img src={HYUNDAI_LOGO_URL} alt="Hyundai" className="auth-page-logo-img" />

          <h1 className="auth-page-title">Sign in to Hyundai</h1>
        </div>

        <form className="auth-page-form" onSubmit={handleSubmit}>
          <label className="auth-page-field">
            <span className="auth-page-field-label">Email</span>
            <input
              type="email"
              className="auth-page-input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              autoFocus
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
                autoComplete="current-password"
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
          </label>

          {errorMessage ? <p className="auth-page-error">{errorMessage}</p> : null}

          <button
            type="submit"
            className="auth-page-btn auth-page-btn--primary"
            disabled={isSubmitting}
          >
            {isSubmitting ? 'Signing in…' : 'Log in'}
          </button>
        </form>

        <div className="auth-page-divider">
          <span>or</span>
        </div>

        <button
          type="button"
          className="auth-page-btn auth-page-btn--ghost"
          onClick={() => void handleGuestContinue()}
          disabled={isSubmitting}
        >
          Continue as Guest
        </button>

        <p className="auth-page-footer">
          New to Hyundai?{' '}
          <Link to="/signup" className="auth-page-link">
            Create a new account
          </Link>
        </p>
      </div>
    </div>
  )
}
