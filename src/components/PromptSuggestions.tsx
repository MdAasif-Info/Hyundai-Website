import { memo } from 'react'

type PromptSuggestionsProps = {
  prompts: string[]
  onSelect: (prompt: string) => void
}

function PromptSuggestionsComponent({ prompts, onSelect }: Readonly<PromptSuggestionsProps>) {
  const safePrompts = Array.isArray(prompts) ? prompts : []

  return (
    <section className="suggestions-block" aria-label="Prompt suggestions">
      <p className="eyebrow">Suggestions:</p>
      <div className="prompt-list">
        {safePrompts.map((prompt) => (
          <button key={prompt} type="button" className="prompt-list__link" onClick={() => onSelect(prompt)}>
            {prompt}
          </button>
        ))}
      </div>
    </section>
  )
}

export const PromptSuggestions = memo(PromptSuggestionsComponent)