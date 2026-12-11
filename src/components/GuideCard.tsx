import { ArrowLeft, X } from 'lucide-react'
import { memo, useState } from 'react'
import type { GuideTurn } from '../../shared/guide'

type GuideCardProps = Readonly<{
  guide: GuideTurn
  disabled: boolean
  onAnswer: (values: string[], labels: string[]) => void
  onBack: () => void
  onCancel: () => void
}>

/**
 * "Just a few quick questions" card. Single-choice questions answer on click;
 * multi-choice questions use checkboxes and a Next button. The parent remounts the
 * card per step (key), so selection and help state reset automatically.
 */
function GuideCardComponent({ guide, disabled, onAnswer, onBack, onCancel }: GuideCardProps) {
  const step = guide.step
  const [selected, setSelected] = useState<string[]>(() => step?.preselected ?? [])
  const [showHelp, setShowHelp] = useState(false)

  if (!step) return null

  const isMulti = step.maxSelections !== undefined
  const max = step.maxSelections ?? 1
  const labelFor = (value: string) => step.options.find((option) => option.value === value)?.label ?? value
  const checkboxOptions = step.options.filter((option) => option.value !== 'help')
  const helpOption = isMulti ? step.options.find((option) => option.value === 'help') : undefined

  const toggle = (value: string) => {
    setSelected((current) => {
      if (current.includes(value)) return current.filter((item) => item !== value)
      // "Any" is exclusive with specific choices.
      if (value === 'any') return ['any']
      const withoutAny = current.filter((item) => item !== 'any')
      return withoutAny.length >= max ? withoutAny : [...withoutAny, value]
    })
  }

  return (
    <section className="guide-card" aria-label="Guided vehicle search">
      <fieldset className="guide-card__box" disabled={disabled}>
        <legend>Just a few quick questions</legend>
        <p className="guide-card__intro">{step.intro}</p>
        {showHelp && step.help ? <p className="guide-card__help">{step.help.text}</p> : null}
        <p className="guide-card__question">{step.question}</p>

        {isMulti ? (
          <>
            <hr className="guide-card__divider" />
            <p className="guide-card__hint">Select up to {max} options</p>
            <div className="guide-card__checks">
              {checkboxOptions.map((option) => (
                <label key={option.value} className="guide-card__check">
                  <input
                    type="checkbox"
                    checked={selected.includes(option.value)}
                    onChange={() => toggle(option.value)}
                    disabled={!selected.includes(option.value) && selected.length >= max && option.value !== 'any'}
                  />
                  <span>{option.label}</span>
                </label>
              ))}
            </div>
            <div className="guide-card__options">
              {helpOption ? (
                <button type="button" className="guide-card__chip" onClick={() => onAnswer(['help'], [helpOption.label])}>
                  {helpOption.label}
                </button>
              ) : null}
              <button
                type="button"
                className="guide-card__chip guide-card__next"
                disabled={selected.length === 0}
                onClick={() => onAnswer(selected, selected.map(labelFor))}
              >
                Next
              </button>
            </div>
          </>
        ) : (
          <div className="guide-card__options">
            {step.options.map((option) => (
              <button key={option.value} type="button" className="guide-card__chip" onClick={() => onAnswer([option.value], [option.label])}>
                {option.label}
              </button>
            ))}
          </div>
        )}

        {step.help ? (
          <button type="button" className="guide-card__chip guide-card__chip--ghost" aria-expanded={showHelp} onClick={() => setShowHelp((open) => !open)}>
            {showHelp ? 'Hide details' : step.help.label}
          </button>
        ) : null}
      </fieldset>

      <div className="guide-card__nav">
        <button type="button" className="guide-card__nav-button" onClick={onBack} disabled={disabled || !guide.can_go_back}>
          <ArrowLeft size={12} aria-hidden="true" /> Back
        </button>
        <button type="button" className="guide-card__nav-button" onClick={onCancel} disabled={disabled}>
          Cancel <X size={12} aria-hidden="true" />
        </button>
      </div>
    </section>
  )
}

export const GuideCard = memo(GuideCardComponent)
