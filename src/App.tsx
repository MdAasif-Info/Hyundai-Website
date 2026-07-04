import { useDeferredValue, useEffect, useRef, useState } from 'react'
import { MessageCircle, Mic, SendHorizontal, X } from 'lucide-react'
import './App.css'
import { ConceptVehicleCard } from './components/ConceptVehicleCard'
import { HeroVideo } from './components/HeroVideo'
import { PromptSuggestions } from './components/PromptSuggestions'
import { VehicleCard } from './components/VehicleCard'
import {
  categories,
  chatIntro,
  primaryNav,
  quickPrompts,
  vehicles,
  type Vehicle,
} from './data/hyundaiData'
import { composeChatAnswer } from './lib/semanticSearch'
import {
  fetchAgentTurn,
  fetchApiHealth,
  fetchCatalogSearch,
  type RemoteSearchHit,
} from './lib/searchApi'
import { applyUiAction, deriveVisibleVehicles, initialUiState } from './lib/uiState'
import type { AgentMessage, AgentTurnInputSource, AgentUsage, UIAction, UIState } from '../shared/agent'

type ApiStatus =
  | { state: 'checking' }
  | { state: 'ready'; provider: string; documentCount: number }
  | { state: 'offline'; message: string }

const CHAT_PANEL_STORAGE_KEY = 'hyundai-chat-collapsed'
const HYUNDAI_HERO_VIDEO =
  'https://s7d1.scene7.com/is/content/hyundai/2026-fifa-hp-palisade-atlas-PROFILE-16x9-v2-0x720-2500k'
const HYUNDAI_HERO_POSTER =
  'https://s7d1.scene7.com/is/image/hyundai/2026-FIFA-hp-desktop-poster-16x9-v2?wid=1600&hei=900&fmt=webp&fit=constrain,1'
const SHOW_USAGE_DEBUG = import.meta.env.VITE_SHOW_USAGE_DEBUG === 'true'

const initialMessages: AgentMessage[] = [
  {
    role: 'assistant',
    content: chatIntro.welcome,
    usage: {
      planner: 'static',
      input_tokens: null,
      output_tokens: null,
      estimated_cost_usd: null,
    },
  },
]

const formatEstimatedCost = (usage: AgentUsage | null | undefined) => {
  if (!usage || usage.estimated_cost_usd === null) {
    return usage?.planner === 'heuristic' ? 'No LLM call (heuristic)' : 'No LLM call'
  }

  return `$${usage.estimated_cost_usd.toFixed(4)}`
}

const findVehiclesByIds = (ids: string[]) =>
  ids
    .map((vehicleId) => vehicles.find((vehicle) => vehicle.id === vehicleId) ?? null)
    .filter((vehicle): vehicle is Vehicle => Boolean(vehicle))

const buildCategoryPrompt = (category: (typeof categories)[number]) => {
  if (category === 'Hybrid and EV') {
    return 'Show me Hybrid and EV vehicles'
  }

  return `Show me ${category}`
}

const getVehicleCollectionLabel = (vehicle: Vehicle, preferredCollection: string | undefined) => {
  const collections = vehicle.collections ?? [vehicle.category]

  if (preferredCollection && collections.includes(preferredCollection as (typeof collections)[number])) {
    return preferredCollection
  }

  return vehicle.category
}

const formatVehicleSuggestionReply = (
  intro: string,
  heading: string,
  hits: Vehicle[],
  preferredCollection: string | undefined,
) => {
  if (hits.length === 0) {
    return intro
  }

  const lead = hits[0]
  const list = hits
    .slice(0, 4)
    .map(
      (vehicle) =>
        `- ${vehicle.model} ┬╖ $${vehicle.msrp.toLocaleString()} ┬╖ ${getVehicleCollectionLabel(vehicle, preferredCollection)}`,
    )
    .join('\n')

  return [
    intro,
    '',
    'As you see on the left side:',
    heading,
    '',
    `Top match: ${lead.year} ${lead.model} starting at $${lead.msrp.toLocaleString()}. ${lead.blurb}`,
    list,
  ].join('\n')
}

function App() {
  const [uiState, setUiState] = useState<UIState>(initialUiState)
  const [messages, setMessages] = useState<AgentMessage[]>(initialMessages)
  const [followUpSuggestions, setFollowUpSuggestions] = useState<string[]>(quickPrompts)
  const [lastActions, setLastActions] = useState<UIAction[]>([])
  const [input, setInput] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isChatCollapsed, setIsChatCollapsed] = useState(() => {
    if (typeof window === 'undefined') {
      return false
    }

    return window.localStorage.getItem(CHAT_PANEL_STORAGE_KEY) === 'true'
  })
  const [apiStatus, setApiStatus] = useState<ApiStatus>({ state: 'checking' })
  const [remotePreview, setRemotePreview] = useState<{
    summary: string
    hits: RemoteSearchHit[]
  } | null>(null)
  const messageListRef = useRef<HTMLDivElement | null>(null)
  const vehicleSectionRef = useRef<HTMLElement | null>(null)
  const comparisonSectionRef = useRef<HTMLElement | null>(null)
  const savedChatScrollRef = useRef(0)
  const shouldRestoreScrollRef = useRef(false)
  const pendingScrollTargetRef = useRef<'vehicles' | 'comparison' | null>(null)
  const deferredInput = useDeferredValue(input)
  const isHomeView =
    uiState.current_page === '/us/en' &&
    uiState.active_filters.body_style === undefined &&
    uiState.active_filters.fuel === undefined &&
    uiState.active_filters.price_max === undefined &&
    (uiState.active_filters.ids?.length ?? 0) === 0

  const showVehicleView = !isHomeView || uiState.open_modal === 'comparison'
  const visibleVehicles = deriveVisibleVehicles(vehicles, uiState)
  const comparisonVehicles = vehicles.filter((vehicle) => uiState.comparison_vehicle_ids.includes(vehicle.id))
  const previewAnswer = deferredInput.trim() ? composeChatAnswer(deferredInput) : null
  const activeCategory = uiState.active_filters.body_style
  const isFutureVehiclesView = activeCategory === 'Future Vehicles'
  const vehicleViewTitle = activeCategory ?? (showVehicleView ? 'Filtered vehicles' : 'Featured vehicles')

  useEffect(() => {
    window.localStorage.setItem(CHAT_PANEL_STORAGE_KEY, String(isChatCollapsed))
  }, [isChatCollapsed])

  useEffect(() => {
    const list = messageListRef.current
    if (!list) {
      return
    }

    if (isChatCollapsed) {
      savedChatScrollRef.current = list.scrollTop
      return
    }

    if (shouldRestoreScrollRef.current) {
      list.scrollTop = savedChatScrollRef.current
      shouldRestoreScrollRef.current = false
      return
    }

    list.scrollTop = list.scrollHeight
  }, [isChatCollapsed, isSubmitting, messages.length])

  useEffect(() => {
    let cancelled = false

    const loadHealth = async () => {
      try {
        const health = await fetchApiHealth()
        if (!cancelled) {
          setApiStatus({
            state: 'ready',
            provider: health.provider,
            documentCount: health.documentCount,
          })
        }
      } catch (error) {
        if (!cancelled) {
          const message = error instanceof Error ? error.message : 'API unavailable'
          setApiStatus({ state: 'offline', message })
        }
      }
    }

    void loadHealth()

    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    let cancelled = false

    if (!deferredInput.trim() || apiStatus.state !== 'ready') {
      setRemotePreview(null)
      return () => {
        cancelled = true
      }
    }

    const lookup = async () => {
      try {
        const response = await fetchCatalogSearch(deferredInput, 4)
        if (!cancelled) {
          setRemotePreview({ summary: response.summary, hits: response.hits })
        }
      } catch {
        if (!cancelled) {
          setRemotePreview(null)
        }
      }
    }

    void lookup()

    return () => {
      cancelled = true
    }
  }, [apiStatus.state, deferredInput])

  useEffect(() => {
    const pendingTarget = pendingScrollTargetRef.current
    if (!pendingTarget) {
      return
    }

    const target = pendingTarget === 'comparison' ? comparisonSectionRef.current : vehicleSectionRef.current
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }

    pendingScrollTargetRef.current = null
  }, [uiState, comparisonVehicles.length])

  const dispatchAction = (uiAction: UIAction | null) => {
    if (uiAction?.type === 'compare_vehicles') {
      pendingScrollTargetRef.current = 'comparison'
    } else if (
      uiAction?.type === 'update_vehicle_filters' ||
      uiAction?.type === 'sort_vehicles' ||
      uiAction?.type === 'navigate' ||
      uiAction?.type === 'clear_filters' ||
      uiAction?.type === 'highlight_vehicle'
    ) {
      pendingScrollTargetRef.current = 'vehicles'
    }

    setUiState((current) => applyUiAction(current, uiAction))
    if (uiAction) {
      setLastActions((current) => [...current.slice(-4), uiAction])
    }
  }

  const collapseChat = () => {
    if (messageListRef.current) {
      savedChatScrollRef.current = messageListRef.current.scrollTop
    }

    setIsChatCollapsed(true)
  }

  const expandChat = () => {
    shouldRestoreScrollRef.current = true
    setIsChatCollapsed(false)
  }

  const submitPrompt = async (prompt: string, inputSource: AgentTurnInputSource = { type: 'free_text' }) => {
    const question = prompt.trim()
    if (!question) {
      return
    }

    setIsSubmitting(true)

    let content = ''
    let nextAction: UIAction | null = null
    let responseUsage: AgentUsage | null = null

    try {
      const response = await fetchAgentTurn({
        prompt: question,
        ui_state: uiState,
        history: messages,
        last_actions: lastActions,
        input_source: inputSource,
      })
      nextAction = response.ui_action
      const projectedState = applyUiAction(uiState, nextAction)
      const usesProjectedFilterSuggestions =
        nextAction?.type === 'update_vehicle_filters' ||
        (nextAction?.type === 'navigate' && projectedState.active_filters.body_style !== undefined)
      const suggestionIds = response.retrieval.sql_vehicle_ids.length > 0
        ? response.retrieval.sql_vehicle_ids
        : response.retrieval.semantic_vehicle_ids
      const suggestionVehicles = nextAction?.type === 'compare_vehicles'
        ? findVehiclesByIds(nextAction.vehicle_ids)
        : usesProjectedFilterSuggestions
          ? deriveVisibleVehicles(vehicles, projectedState).slice(0, 4)
          : suggestionIds.length > 0
            ? findVehiclesByIds(suggestionIds)
            : deriveVisibleVehicles(vehicles, projectedState).slice(0, 4)
      content = formatVehicleSuggestionReply(
        response.response,
        'Suggested vehicles',
        suggestionVehicles,
        projectedState.active_filters.body_style,
      )
      responseUsage = response.usage
      setFollowUpSuggestions(Array.isArray(response.suggestions) && response.suggestions.length > 0 ? response.suggestions : quickPrompts)
      if (apiStatus.state !== 'ready') {
        setApiStatus({ state: 'ready', provider: 'api', documentCount: 0 })
      }
    } catch (error) {
      try {
        const response = composeChatAnswer(question)
        content = formatVehicleSuggestionReply(
          response.summary,
          'Local retrieval preview',
          response.hits.map((hit) => hit.vehicle),
          uiState.active_filters.body_style,
        )
        const message = error instanceof Error ? error.message : 'Agent request failed'
        content = `${content}\n\nFalling back to local retrieval because the agent API failed: ${message}`
        responseUsage = {
          planner: 'local_fallback',
          input_tokens: null,
          output_tokens: null,
          estimated_cost_usd: null,
        }
        setApiStatus({ state: 'offline', message })
      } catch {
        const message = error instanceof Error ? error.message : 'Agent request failed'
        content = `The planner request failed and local fallback also failed: ${message}`
        responseUsage = {
          planner: 'local_fallback',
          input_tokens: null,
          output_tokens: null,
          estimated_cost_usd: null,
        }
        setApiStatus({ state: 'offline', message })
      }
    }

    setMessages((current) => [
      ...current,
      { role: 'user', content: question },
      { role: 'assistant', content, usage: responseUsage },
    ])
    dispatchAction(nextAction)
    setInput('')
    setIsSubmitting(false)
  }

  return (
    <div className={`app-shell ${isChatCollapsed ? 'chat-collapsed' : 'chat-expanded'}`}>
      <header className="site-header">
        <div className="brand-lockup">
          <span className="brand-mark">HYUNDAI</span>
          <span className="brand-subtitle">Official site</span>
        </div>
        <nav aria-label="Primary">
          {primaryNav.map((item) => (
            <a href="https://www.hyundaiusa.com/us/en" key={item}>
              {item}
            </a>
          ))}
        </nav>
      </header>

      <main className="layout">
        <section className={`experience-panel ${!showVehicleView ? 'experience-panel--home' : ''}`}>
          {!showVehicleView ? (
            <section className="hero-home hero-home--expanded">
              <HeroVideo videoUrl={HYUNDAI_HERO_VIDEO} posterUrl={HYUNDAI_HERO_POSTER} />
              <div className="hero-overlay" />

              <div className="hero-content">
                <p className="eyebrow">Official Hyundai lineup</p>
                <h1>Cars, SUVs and EVs made simple.</h1>
                <p className="hero-copy">
                  Browse the lineup, then ask HeyHyundai to narrow the page by body style, budget,
                  powertrain or comparison intent.
                </p>
              </div>
            </section>
          ) : (
            <>
              <div className="section-heading section-heading--vehicle-view">
                <div>
                  <p className="eyebrow">Vehicle lineup</p>
                  <h2>{vehicleViewTitle}</h2>
                </div>
              </div>

              <section className="vehicle-section" ref={vehicleSectionRef}>
                <section
                  className={`vehicle-grid ${isFutureVehiclesView ? 'vehicle-grid--concepts' : ''}`}
                  aria-label="Visible vehicles"
                >
                  {visibleVehicles.map((vehicle) => (
                    isFutureVehiclesView ? (
                      <ConceptVehicleCard key={vehicle.id} vehicle={vehicle} />
                    ) : (
                      <VehicleCard
                        key={vehicle.id}
                        vehicle={vehicle}
                        highlighted={uiState.highlighted_vehicle_id === vehicle.id}
                      />
                    )
                  ))}
                </section>
              </section>
            </>
          )}

          {uiState.open_modal === 'comparison' && comparisonVehicles.length > 0 ? (
            <section className="comparison-panel" aria-label="Comparison view" ref={comparisonSectionRef}>
              <div className="comparison-header">
                <div>
                  <p className="eyebrow">Comparison View</p>
                  <h3>{comparisonVehicles.map((vehicle) => vehicle.model).join(' vs ')}</h3>
                </div>
                <button type="button" onClick={() => setUiState((current) => ({ ...current, open_modal: null }))}>
                  Close
                </button>
              </div>
              <div className="comparison-grid">
                {comparisonVehicles.map((vehicle) => (
                  <div className="comparison-column" key={vehicle.id}>
                    <div className="comparison-visual" style={{ background: vehicle.color }}>
                      {vehicle.sourceImageUrl ? (
                        <img className="comparison-image" src={vehicle.sourceImageUrl} alt={`${vehicle.year} ${vehicle.model}`} />
                      ) : (
                        <div className="vehicle-silhouette" />
                      )}
                    </div>
                    <strong>{vehicle.model}</strong>
                    <span>{vehicle.powertrain}</span>
                    <span>${vehicle.msrp.toLocaleString()} MSRP</span>
                    <span>{vehicle.blurb}</span>
                  </div>
                ))}
              </div>
            </section>
          ) : null}
        </section>

        <aside className={`chat-panel ${isChatCollapsed ? 'collapsed' : 'expanded'}`} aria-label="HeyHyundai chatbot clone">
          <div className="chat-header">
            <div>
              <p className="eyebrow">{chatIntro.title}</p>
              <h2>Ask about the lineup</h2>
            </div>
            <button type="button" className="chat-close" onClick={collapseChat} aria-label="Collapse chatbot">
              <X size={16} strokeWidth={2} />
            </button>
          </div>

          <p className="chat-note">
            {apiStatus.state === 'offline' ? apiStatus.message : chatIntro.note}
          </p>

          <div className="message-list" ref={messageListRef} aria-live="polite">
            {messages.map((message, index) => (
              <div key={`${message.role}-${index}`}>
                <div className={`message-row ${message.role}`}>
                  <div className="message-stack">
                    <div
                      className={`message ${message.role} message-animate ${index === 0 && message.role === 'assistant' ? 'welcome-bubble' : ''}`}
                    >
                      {message.content}
                    </div>
                    {SHOW_USAGE_DEBUG && message.role === 'assistant' ? (
                      <details className="usage-disclosure">
                        <summary>Token usage</summary>
                        <div className="usage-disclosure__content">
                          <p>Planner used: {message.usage?.planner ?? 'unknown'}</p>
                          <p>Input tokens: {message.usage?.input_tokens?.toLocaleString() ?? 'N/A'}</p>
                          <p>Output tokens: {message.usage?.output_tokens?.toLocaleString() ?? 'N/A'}</p>
                          <p>Estimated cost: {formatEstimatedCost(message.usage)}</p>
                        </div>
                      </details>
                    ) : null}
                  </div>
                </div>
                {index === 0 && message.role === 'assistant' ? (
                  <section className="chat-category-block" aria-label="Vehicle category shortcuts">
                    <p className="eyebrow">What are you looking for today?</p>
                    <div className="chat-category-list">
                      {categories.map((category) => (
                        <button
                          key={category}
                          type="button"
                          className={category === activeCategory ? 'active' : ''}
                          onClick={() =>
                            void submitPrompt(buildCategoryPrompt(category), {
                              type: 'category_button',
                              category,
                            })}
                        >
                          {category}
                        </button>
                      ))}
                    </div>
                  </section>
                ) : null}
              </div>
            ))}
            {isSubmitting ? (
              <div className="message-row assistant">
                <div className="message assistant thinking-indicator" aria-label="HeyHyundai is thinking">
                  <span>HeyHyundai is thinking</span>
                  <span className="thinking-dots" aria-hidden="true">
                    <span />
                    <span />
                    <span />
                  </span>
                </div>
              </div>
            ) : null}
          </div>

          {previewAnswer ? (
            <div className="preview-card preview-inline">
              <p className="eyebrow">{remotePreview ? 'pgvector preview' : 'Local retrieval preview'}</p>
              <strong>{remotePreview?.summary ?? previewAnswer.summary}</strong>
              <ul>
                {remotePreview
                  ? remotePreview.hits.map((hit) => (
                      <li key={hit.id}>
                        {hit.model} ┬╖ ${hit.msrp.toLocaleString()} ┬╖ {getVehicleCollectionLabel(hit, activeCategory)}
                      </li>
                    ))
                  : previewAnswer.hits.map((hit) => (
                      <li key={hit.vehicle.id}>
                        {hit.vehicle.model} ┬╖ ${hit.vehicle.msrp.toLocaleString()} ┬╖{' '}
                        {getVehicleCollectionLabel(hit.vehicle, activeCategory)}
                      </li>
                    ))}
              </ul>
            </div>
          ) : null}

          <PromptSuggestions prompts={followUpSuggestions} onSelect={(prompt) => void submitPrompt(prompt)} />

          <label className="composer" htmlFor="chat-input">
            <div className="composer-shell">
              <button type="button" className="composer-mic" aria-label="Voice input" tabIndex={0}>
                <Mic size={16} strokeWidth={2} />
              </button>
              <textarea
                id="chat-input"
                rows={1}
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault()
                    void submitPrompt(input)
                  }
                }}
                placeholder="Chat with HeyHyundai"
                aria-label="Chat with HeyHyundai"
              />
              <button type="button" onClick={() => void submitPrompt(input)} disabled={isSubmitting} aria-label="Send message">
                <SendHorizontal size={16} strokeWidth={2.2} />
              </button>
            </div>
          </label>
        </aside>
      </main>

      <button
        type="button"
        className={`chat-fab ${isChatCollapsed ? 'visible' : 'hidden'}`}
        onClick={expandChat}
        aria-label="Open HeyHyundai"
      >
        <MessageCircle size={18} strokeWidth={2.1} />
      </button>
    </div>
  )
}

export default App
