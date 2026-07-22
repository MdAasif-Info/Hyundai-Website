import { useState, type FormEvent } from 'react'
import type { AuthStatus } from '../../shared/agent'
import { AuthClientError, login, logout, signup } from '../lib/authClient'

type AuthMode = 'login' | 'signup' | null

type AuthControlsProps = {
  auth: AuthStatus | null
  disabled?: boolean
  onAuthResolved: () => Promise<void> | void
}

const readAuthErrorMessage = (error: unknown) => {
  if (!(error instanceof AuthClientError)) {
    return 'Unable to complete that request right now.'
  }

  switch (error.errorCode) {
    case 'AUTH_INVALID_CREDENTIALS':
      return 'Invalid email or password.'
    case 'AUTH_WEAK_PASSWORD':
      return 'Password must be at least 12 characters and include uppercase, lowercase, and a number.'
    case 'AUTH_INVALID_EMAIL':
      return 'Enter a valid email address.'
    case 'AUTH_INVALID_NAME':
      return 'Enter your name to create an account.'
    case 'AUTH_INVALID_INPUT':
      return 'Email and password are required.'
    case 'AUTH_SIGNUP_FAILED':
      return 'Unable to create that account.'
    default:
      return error.message
  }
}

export function AuthControls({ auth, disabled = false, onAuthResolved }: AuthControlsProps) {
  const [mode, setMode] = useState<AuthMode>(null)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const closePanel = () => {
    setMode(null)
    setErrorMessage(null)
    setPassword('')
  }

  const handleOpenMode = (nextMode: Exclude<AuthMode, null>) => {
    setMode(nextMode)
    setErrorMessage(null)
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!mode || disabled || isSubmitting) {
      return
    }

    setIsSubmitting(true)
    setErrorMessage(null)

    try {
      if (mode === 'signup') {
        await signup(name, email, password)
      } else {
        await login(email, password)
      }

      await onAuthResolved()
      closePanel()
    } catch (error) {
      setErrorMessage(readAuthErrorMessage(error))
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleLogout = async () => {
    if (disabled || isSubmitting) {
      return
    }

    setIsSubmitting(true)
    setErrorMessage(null)

    try {
      await logout()
      await onAuthResolved()
      closePanel()
      setName('')
      setEmail('')
      setPassword('')
    } catch (error) {
      setErrorMessage(readAuthErrorMessage(error))
    } finally {
      setIsSubmitting(false)
    }
  }

  const isAuthenticated = auth?.kind === 'authenticated'
  const statusLabel = isAuthenticated ? `Signed in as ${auth.user.email}` : 'Guest session'

  return (
    <div className="auth-controls">
      <div className="auth-status-block">
        <span className="auth-status-label">Session</span>
        <span className="auth-status-value" aria-live="polite">
          {auth ? statusLabel : 'Restoring session'}
        </span>
      </div>

      <div className="auth-actions">
        {isAuthenticated ? (
          <button type="button" className="auth-action-button" onClick={() => void handleLogout()} disabled={disabled || isSubmitting}>
            {isSubmitting ? 'Signing out...' : 'Log out'}
          </button>
        ) : (
          <>
            <button
              type="button"
              className={`auth-action-button ${mode === 'login' ? 'active' : ''}`}
              onClick={() => handleOpenMode('login')}
              disabled={disabled || isSubmitting}
            >
              Log in
            </button>
            <button
              type="button"
              className={`auth-action-button ${mode === 'signup' ? 'active' : ''}`}
              onClick={() => handleOpenMode('signup')}
              disabled={disabled || isSubmitting}
            >
              Sign up
            </button>
          </>
        )}
      </div>

      {!isAuthenticated && mode ? (
        <form className="auth-panel" onSubmit={(event) => void handleSubmit(event)}>
          <p className="auth-panel-title">{mode === 'signup' ? 'Create account' : 'Log in to resume'}</p>

          {mode === 'signup' ? (
            <label className="auth-field">
              <span>Name</span>
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                autoComplete="name"
                aria-label="Name"
                disabled={disabled || isSubmitting}
              />
            </label>
          ) : null}

          <label className="auth-field">
            <span>Email</span>
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
              aria-label="Email"
              disabled={disabled || isSubmitting}
            />
          </label>

          <label className="auth-field">
            <span>Password</span>
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              aria-label="Password"
              disabled={disabled || isSubmitting}
            />
          </label>

          {errorMessage ? (
            <p className="auth-error" role="alert">
              {errorMessage}
            </p>
          ) : null}

          <div className="auth-panel-actions">
            <button type="submit" className="auth-action-button auth-action-button--primary" disabled={disabled || isSubmitting}>
              {isSubmitting ? (mode === 'signup' ? 'Creating account...' : 'Logging in...') : mode === 'signup' ? 'Create account' : 'Log in'}
            </button>
            <button type="button" className="auth-action-button" onClick={closePanel} disabled={disabled || isSubmitting}>
              Cancel
            </button>
          </div>
        </form>
      ) : errorMessage ? (
        <p className="auth-error" role="alert">
          {errorMessage}
        </p>
      ) : null}
    </div>
  )
}