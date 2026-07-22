import { MessageCircle } from 'lucide-react'
import { useEffect } from 'react'

type WelcomePopupProps = Readonly<{
  open: boolean
  onTryItOut: () => void
  onDismiss: () => void
}>

export function WelcomePopup(props: WelcomePopupProps) {
  const { open, onTryItOut, onDismiss } = props

  useEffect(() => {
    if (!open) {
      return undefined
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onDismiss()
      }
    }

    globalThis.window.addEventListener('keydown', handleKeyDown)
    return () => globalThis.window.removeEventListener('keydown', handleKeyDown)
  }, [open, onDismiss])

  if (!open) {
    return null
  }

  return (
    <div className="welcome-popup-backdrop">
      <button
        type="button"
        className="welcome-popup-scrim"
        aria-label="Close welcome popup"
        onClick={onDismiss}
      />
      <dialog
        className="welcome-popup-card"
        open
        aria-labelledby="welcome-popup-title"
        aria-describedby="welcome-popup-body"
      >
        <div className="welcome-popup-accent" aria-hidden="true" />
        <div className="welcome-popup-icon" aria-hidden="true">
          <MessageCircle size={18} strokeWidth={2.1} />
        </div>
        <div className="welcome-popup-copy">
          <p className="eyebrow">HeyHyundai</p>
          <h2 id="welcome-popup-title">Meet HeyHyundai</h2>
          <p id="welcome-popup-body">
            Your AI assistant for finding the right Hyundai. Ask about models,
            features, pricing, or comparisons anytime.
          </p>
        </div>
        <div className="welcome-popup-actions">
          <button type="button" className="welcome-popup-primary" onClick={onTryItOut}>
            Try it out
          </button>
          <button type="button" className="welcome-popup-secondary" onClick={onDismiss}>
            Maybe later
          </button>
        </div>
      </dialog>
    </div>
  )
}