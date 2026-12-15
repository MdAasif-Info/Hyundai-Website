import { memo } from 'react'
import { ArrowUpRight, Lightbulb } from 'lucide-react'

type PromptSuggestionsProps = {
  prompts: string[]
  onSelect: (prompt: string) => void
}

function PromptSuggestionsComponent({ prompts, onSelect }: Readonly<PromptSuggestionsProps>) {
  const safePrompts = Array.isArray(prompts) ? prompts : []

  return (
    // Keyed by the prompt set so a new set of suggestions animates in.
    <section className="suggestions-block" aria-label="Prompt suggestions" key={safePrompts.join('|')}>
      <p className="eyebrow suggestions-block__title">
        <Lightbulb size={12} strokeWidth={2.2} aria-hidden="true" />
        Suggestions:
      </p>
      <div className="prompt-list">
        {safePrompts.map((prompt, index) => (
          <button
            key={prompt}
            type="button"
            className="prompt-list__link"
            style={{ animationDelay: `${index * 45}ms` }}
            onClick={() => onSelect(prompt)}
          >
            <span>{prompt}</span>
            <ArrowUpRight className="prompt-list__icon" size={13} strokeWidth={2.2} aria-hidden="true" />
          </button>
        ))}
      </div>
    </section>
  )
}

export const PromptSuggestions = memo(PromptSuggestionsComponent)
