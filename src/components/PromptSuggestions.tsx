import { memo } from 'react'

type PromptSuggestionsProps = {
  prompts: string[]
  onSelect: (prompt: string) => void
}

function PromptSuggestionsComponent({ prompts, onSelect }: PromptSuggestionsProps) {
  return (
    <section className="suggestions-block" aria-label="Prompt suggestions">
      <p className="eyebrow">Suggestions:</p>
      <div className="prompt-list">
        {prompts.map((prompt) => (
          <button key={prompt} type="button" onClick={() => onSelect(prompt)}>
            {prompt}
          </button>
        ))}
      </div>
    </section>
  )
}

export const PromptSuggestions = memo(PromptSuggestionsComponent)