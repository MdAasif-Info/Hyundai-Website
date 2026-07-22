import { useEffect, useRef, useState } from 'react'
import { ChevronDown, CircleUserRound, LogOut } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { AuthStatus } from '../../shared/agent'

type ProfileMenuProps = Readonly<{
  auth: AuthStatus | null
  disabled?: boolean
  onLogout: () => void
}>

export function ProfileMenu({ auth, disabled = false, onLogout }: ProfileMenuProps) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)

  // Close on outside click
  useEffect(() => {
    if (!open) return undefined

    const handlePointerDown = (event: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }

    document.addEventListener('pointerdown', handlePointerDown)
    return () => document.removeEventListener('pointerdown', handlePointerDown)
  }, [open])

  // Close on Escape
  useEffect(() => {
    if (!open) return undefined

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [open])

  const isAuthenticated = auth?.kind === 'authenticated'
  const displayName = isAuthenticated
    ? auth.user.name?.trim() || auth.user.email.split('@')[0]
    : 'Guest session'
  const email = isAuthenticated ? auth.user.email : null

  return (
    <div className="profile-menu-wrap" ref={wrapRef}>
      <button
        type="button"
        className="profile-icon-btn"
        aria-label="Profile menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
      >
        <CircleUserRound size={17} strokeWidth={1.8} className="profile-icon-glyph" aria-hidden="true" />
        <ChevronDown size={14} strokeWidth={2} className={`profile-icon-caret${open ? ' open' : ''}`} aria-hidden="true" />
      </button>

      {open ? (
        <div className="profile-dropdown" role="menu">
          <div className="profile-dropdown-header">
            <div className="profile-dropdown-label">{isAuthenticated ? 'Signed in' : 'Session'}</div>
            <div className="profile-dropdown-identity">
              <div className="profile-dropdown-name">{displayName}</div>
              {email ? <div className="profile-dropdown-email">{email}</div> : null}
            </div>
          </div>

          {isAuthenticated ? (
            <button
              type="button"
              className="profile-dropdown-item profile-dropdown-item--danger"
              role="menuitem"
              onClick={() => {
                setOpen(false)
                onLogout()
              }}
            >
              <LogOut size={16} strokeWidth={1.9} aria-hidden="true" />
              Log out
            </button>
          ) : (
            <Link
              to="/login"
              className="profile-dropdown-item"
              role="menuitem"
              onClick={() => setOpen(false)}
            >
              Log in / Sign up
            </Link>
          )}
        </div>
      ) : null}
    </div>
  )
}
