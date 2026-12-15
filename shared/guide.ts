/**
 * Guided "quick questions" vehicle search. The server owns the questions and the
 * filtering; the client only renders the current step and sends answers back.
 */

export type GuideQuestionId = 'body' | 'budget' | 'seats' | 'fuel' | 'outlet' | 'commute' | 'priority'

export type GuideFuel = 'gas' | 'hybrid' | 'phev' | 'ev'

export type GuideOption = { value: string; label: string }

export type GuideStep = {
  questionId: GuideQuestionId
  /** Context shown above the question, e.g. "There are 8 models that fit your criteria…". */
  intro: string
  question: string
  options: GuideOption[]
  /** Present for multi-select questions (checkboxes + Next). */
  maxSelections?: number
  /** Options ticked by default, e.g. the recommended fuel types. */
  preselected?: string[]
  /** "Learn about …" explainer the user can open without answering. */
  help?: { label: string; text: string }
  /**
   * Numeric answer instead of options (the budget): the chat shows a slider from `min`
   * to `max`, voice takes a spoken amount. The answer value is the chosen maximum, e.g. "40000".
   */
  range?: { min: number; max: number; step: number }
}

export type GuideAnswer = { questionId: GuideQuestionId; values: string[] }

/** Criteria taken from the prompt that started the guide ("SUVs under $50,000"). */
export type GuideSeed = {
  body_style?: string
  price_max?: number
  fuels?: GuideFuel[]
}

/** Everything needed to recompute the guide; the client sends it back with each answer. */
export type GuideState = { seed: GuideSeed; answers: GuideAnswer[] }

export type GuideTurn = {
  state: GuideState
  /** Next question, or null when the guide has finished with a recommendation. */
  step: GuideStep | null
  match_count: number
  vehicle_ids: string[]
  top_vehicle_id?: string
  can_go_back: boolean
}
