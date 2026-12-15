import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowUp, Car, CarFront, Compass, Gauge, MessageCircle, MessageSquareText, Mic, Rocket, Square, Volume2, X, Zap, type LucideIcon } from 'lucide-react'
import { Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import './App.css'
import hyundaiHeaderLogo from './assets/fifa-logo-hyundai.png'
import { BrowseExperience } from './components/BrowseExperience'
import { ProfileMenu } from './components/ProfileMenu'
import { PromptSuggestions } from './components/PromptSuggestions'
import { GuideCard } from './components/GuideCard'
import { WelcomePopup } from './components/WelcomePopup'
import { VoiceButton, type VoiceButtonHandle, type VoiceInputMode, type VoiceInputStatus } from './components/VoiceButton'
import { VoiceWave, type VoiceWaveMode } from './components/VoiceWave'
import { isBrowserRecognitionSupported, isBrowserSynthesisSupported } from './lib/voice/browserSpeech'
import { isRecordingSupported } from './lib/voice/useVoiceRecorder'
import { useSpeechPlayback } from './lib/voice/useSpeechPlayback'
import { fetchVoiceConfig } from './lib/voice/voiceApi'
import { buildSpokenReply } from '../shared/spokenText'
import { matchGuideAnswer, spokenGuideStep } from '../shared/guideVoice'
import { VOICE_NOT_UNDERSTOOD, type VoiceConfigResponse } from '../shared/voice'
import {
  categories,
  chatIntro,
  primaryNav,
  quickPrompts,
  type Vehicle,
  type VehicleSpecKey,
} from './data/hyundaiData'
import { getVehicles, loadVehicleCatalog, useVehicles } from './lib/vehicleCatalog'
import { loadHeroSlides, useHeroSlides, withOfferSlide } from './lib/heroSlides'
import { composeChatAnswer } from './lib/semanticSearch'
import {
  fetchAgentTurn,
  fetchBootstrap,
  fetchGuideStep,
  fetchApiHealth,
  fetchSyncState,
} from './lib/searchApi'
import { dispatchNavigationSideEffects } from './lib/actionDispatch'
import { buildAssistantReplyContent, formatVehicleSuggestionReply } from './lib/assistantReply'
import { canOpenComparison, toggleComparisonSelection } from './lib/comparisonSelection'
import {
  applyUiAction,
  closeComparisonUnlessComparing,
  browseRoutePaths,
  buildInitialUiStateFromPathname,
  deriveVisibleVehicles,
  hasActiveFilters,
  HOME_ROUTE,
  routeToBodyStyle,
} from './lib/uiState'
import { LoginPage } from './pages/LoginPage'
import { SignupPage } from './pages/SignupPage'
import { VehicleDetailPage } from './pages/VehicleDetailPage'
import { ResumePrompt } from './components/ResumePrompt'
import { buildFollowUpSuggestions } from '../server/agent/followUpSuggestions'
import { logout } from './lib/authClient'
import {
  clearSuppressBootstrapHistory,
  clearPendingSessionResume,
  clearGuestSessionEvents,
  logSessionEvent,
  makeAddToCompareEvent,
  makeBuildAndPriceStartedEvent,
  makeChatEvent,
  makeFilterAppliedEvent,
  makeRemoveFromCompareEvent,
  makeViewVehicleEvent,
  persistSuppressBootstrapHistory,
  persistPendingSessionResume,
  persistGuestResumeSnapshot,
  readPendingSessionResume,
  readSuppressBootstrapHistory,
} from './lib/sessionEvents'
import type { SessionResumeData, SessionSummaryExtract } from '../shared/sessionEvents'
import type { GuideState, GuideTurn } from '../shared/guide'
import type { AgentMessage, AgentTurnInputSource, AgentUsage, AuthStatus, ConversationStateSnapshot, SessionBootstrapResponse, SyncStateRequest, UIAction, UIState } from '../shared/agent'

type ApiStatus =
  | { state: 'checking' }
  | { state: 'ready'; provider: string; documentCount: number }
  | { state: 'offline'; message: string }

type BootstrapStatus = 'loading' | 'ready'

type ActiveSpecView = {
  vehicleIds: string[]
  highlightedSpecs: VehicleSpecKey[]
}

const HYUNDAI_HERO_VIDEO =
  'https://s7d1.scene7.com/is/content/hyundai/2026-fifa-hp-palisade-atlas-PROFILE-16x9-v2-0x720-2500k'
const HYUNDAI_HERO_POSTER =
  'https://s7d1.scene7.com/is/image/hyundai/2026-FIFA-hp-desktop-poster-16x9-v2?wid=1600&hei=900&fmt=webp&fit=constrain,1'
const SHOW_USAGE_DEBUG = import.meta.env.VITE_SHOW_USAGE_DEBUG === 'true'
// Starts the guided "quick questions" flow (server/agent/guide.ts matches "guide me").
const GUIDE_ME_PROMPT = 'Guide me to the right Hyundai'

const MAX_VOICE_MISSES = 2
const AUTO_LISTEN_DELAY_MS = 350
const VOICE_TAP_TO_SPEAK = "I still couldn't hear you. Tap the mic whenever you're ready to talk."

let messageIdCounter = 0
const nextMessageId = () => `msg-${Date.now().toString(36)}-${(messageIdCounter += 1)}`

const categoryIcons: Partial<Record<string, LucideIcon>> = {
  'Hybrid and EV': Zap,
  SUVs: CarFront,
  Sedans: Car,
  Performance: Gauge,
  'Future Vehicles': Rocket,
}
const MANUAL_SYNC_DELAY_MS = 1200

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

const FREE_TEXT_INPUT_SOURCE: AgentTurnInputSource = { type: 'free_text' }

const syncEventActionTypes = new Set<UIAction['type']>([
  'highlight_vehicle',
  'update_vehicle_filters',
  'compare_vehicles',
])

const buildLastActions = (current: UIAction[], nextAction: UIAction | null) =>
  nextAction ? [...current.slice(-4), nextAction] : current

const normalizePathnameForUiState = (pathname: string) => (pathname === '/' ? HOME_ROUTE : pathname)

const isAuthRoutePath = (pathname: string) => pathname === '/login' || pathname === '/signup'

/** Shown by "Back to lineup" when the user reached a detail page from the landing hero. */
const ALL_VEHICLES_PAGE = '/us/en/vehicles'

/** The grid the user left for a vehicle detail page (filters, sort), or the full lineup. */
const buildLineupUiState = (lastBrowseUiState: UIState | null, currentUiState: UIState): UIState => {
  const base = lastBrowseUiState ?? currentUiState
  const cameFromLanding = base.current_page === HOME_ROUTE && !hasActiveFilters(base.active_filters)
  return {
    ...currentUiState,
    current_page: cameFromLanding || base.current_page.startsWith('/vehicles/') ? ALL_VEHICLES_PAGE : base.current_page,
    current_component: 'VehicleGrid',
    active_filters: base.current_page.startsWith('/vehicles/') ? {} : base.active_filters,
    sort_option: base.sort_option,
    selected_vehicle: null,
    highlighted_vehicle_id: base.highlighted_vehicle_id,
    open_modal: null,
  }
}

const buildRouteUiState = (pathname: string, currentUiState: UIState) => {
  const normalizedPathname = normalizePathnameForUiState(pathname)

  if (normalizedPathname === HOME_ROUTE) {
    return {
      ...currentUiState,
      current_page: HOME_ROUTE,
      current_component: 'VehicleGrid',
      open_modal: null,
    }
  }

  const routeUiState = buildInitialUiStateFromPathname(normalizedPathname)
  return {
    ...currentUiState,
    current_page: routeUiState.current_page,
    current_component: routeUiState.current_component,
    active_filters: routeUiState.active_filters,
    selected_vehicle: routeUiState.selected_vehicle,
    highlighted_vehicle_id: routeUiState.highlighted_vehicle_id,
    open_modal: null,
  }
}

const buildManualSyncEventAction = (uiAction: UIAction | null) => {
  if (!uiAction) {
    return null
  }

  if (uiAction.type === 'navigate' && uiAction.url.startsWith('/vehicles/')) {
    return {
      type: 'highlight_vehicle',
      id: uiAction.url.replace('/vehicles/', ''),
    } as const
  }

  if (!syncEventActionTypes.has(uiAction.type)) {
    return null
  }

  if (uiAction.type === 'compare_vehicles' && uiAction.vehicle_ids.length < 2) {
    return null
  }

  return uiAction
}

const normalizeSyncEventAction = (uiAction: UIAction | null) => {
  return buildManualSyncEventAction(uiAction)
}

const isSpecificRoute = (pathname: string) => pathname.startsWith('/vehicles/') || Boolean(routeToBodyStyle[pathname])

const reconcileBootstrapUiState = (pathname: string, persistedUiState: UIState) => {
  if (!isSpecificRoute(pathname)) {
    return persistedUiState
  }

  const routeUiState = buildInitialUiStateFromPathname(pathname)

  if (pathname.startsWith('/vehicles/')) {
    return {
      ...persistedUiState,
      current_page: routeUiState.current_page,
      current_component: routeUiState.current_component,
      active_filters: routeUiState.active_filters,
      selected_vehicle: routeUiState.selected_vehicle,
      highlighted_vehicle_id: routeUiState.highlighted_vehicle_id,
      comparison_vehicle_ids: [],
      open_modal: null,
    }
  }

  return {
    ...persistedUiState,
    current_page: routeUiState.current_page,
    current_component: routeUiState.current_component,
    active_filters: routeUiState.active_filters,
    selected_vehicle: null,
    highlighted_vehicle_id: null,
    comparison_vehicle_ids: [],
    open_modal: null,
  }
}

const buildBootstrapMessages = (conversation: ConversationStateSnapshot) => {
  const hydratedMessages = conversation.messages.length > 0 ? conversation.messages : initialMessages

  if (!conversation.resume_greeting) {
    return hydratedMessages
  }

  return [
    { role: 'assistant' as const, content: conversation.resume_greeting },
    ...hydratedMessages,
  ]
}

const formatEstimatedCost = (usage: AgentUsage | null | undefined) => {
  if (!usage || usage.estimated_cost_usd === null) {
    return usage?.planner === 'heuristic' ? 'No LLM call (heuristic)' : 'No LLM call'
  }

  return `$${usage.estimated_cost_usd.toFixed(4)}`
}

const findVehiclesByIds = (ids: string[]) =>
  ids
    .map((vehicleId) => getVehicles().find((vehicle) => vehicle.id === vehicleId) ?? null)
    .filter((vehicle): vehicle is Vehicle => Boolean(vehicle))

const sameSuggestions = (left: string[], right: string[]) =>
  left.length === right.length && left.every((value, index) => value === right[index])

/** Identifies the grid a set of pinned suggestion chips belongs to. */
const suggestionPinKey = (state: UIState) =>
  `${state.current_page}|${(state.active_filters.ids ?? []).join(',')}|${state.highlighted_vehicle_id ?? ''}`

const buildContextualSuggestions = ({
  isDetailRoute,
  uiState,
  visibleVehicles,
  comparisonVehicles,
}: {
  isDetailRoute: boolean
  uiState: UIState
  visibleVehicles: Vehicle[]
  comparisonVehicles: Vehicle[]
}) => {
  const hasNoScopedView =
    uiState.current_page === '/us/en' &&
    !hasActiveFilters(uiState.active_filters) &&
    comparisonVehicles.length === 0 &&
    !isDetailRoute

  if (hasNoScopedView) {
    return quickPrompts
  }

  if (uiState.open_modal === 'comparison' && comparisonVehicles.length > 0) {
    return buildFollowUpSuggestions({
      category: uiState.active_filters.body_style,
      filters: uiState.active_filters,
      vehicles: comparisonVehicles,
    })
  }

  if (isDetailRoute && uiState.selected_vehicle) {
    const selectedVehicle = getVehicles().find((vehicle) => vehicle.id === uiState.selected_vehicle) ?? null
    if (selectedVehicle) {
      return buildFollowUpSuggestions({
        filters: uiState.active_filters,
        vehicles: [selectedVehicle],
      })
    }
  }

  const scopedVehicles = visibleVehicles.length > 0 ? visibleVehicles : getVehicles()
  return buildFollowUpSuggestions({
    category: uiState.active_filters.body_style,
    filters: uiState.active_filters,
    vehicles: scopedVehicles,
  })
}

const buildCategoryPrompt = (category: (typeof categories)[number]) => {
  if (category === 'Hybrid and EV') {
    return 'Show me Hybrid and EV vehicles'
  }

  return `Show me ${category}`
}

const categoryRouteByName: Record<(typeof categories)[number], string> = {
  'Hybrid and EV': '/us/en/hybrid-and-ev',
  SUVs: '/us/en/suvs',
  Sedans: '/us/en/sedans',
  Performance: '/us/en/performance',
  'Future Vehicles': '/us/en/future-vehicles',
}

const buildFreshChatUiState = () => buildInitialUiStateFromPathname(HOME_ROUTE)

const readResumeDetailRoute = (resumeData: SessionResumeData): string | null => {
  if (resumeData.lastUiState?.current_page?.startsWith('/vehicles/')) {
    return resumeData.lastUiState.current_page
  }

  const lastNavigateAction = [...resumeData.lastActions]
    .reverse()
    .find((action) => action.type === 'navigate' && action.url.startsWith('/vehicles/'))

  return lastNavigateAction?.url ?? null
}

const buildResumeUiState = ({
  pathname,
  currentUiState,
  resumeData,
}: {
  pathname: string
  currentUiState: UIState
  resumeData: SessionResumeData
}): UIState => {
  const resumeDetailRoute = readResumeDetailRoute(resumeData)
  const routeUiState: UIState = buildRouteUiState(
    resumeDetailRoute ?? normalizePathnameForUiState(pathname),
    currentUiState,
  )
  const lastUiState = resumeData.lastUiState

  if (!lastUiState) {
    return resumeData.lastActions.reduce<UIState>(
      (nextUiState, action) => applyUiAction(nextUiState, action),
      routeUiState,
    )
  }

  const shouldOpenComparison =
    lastUiState.open_modal === 'comparison' &&
    Array.isArray(lastUiState.comparison_vehicle_ids) &&
    lastUiState.comparison_vehicle_ids.length >= 2

  return {
    ...routeUiState,
    active_filters: lastUiState.active_filters,
    selected_vehicle: lastUiState.selected_vehicle,
    comparison_vehicle_ids: lastUiState.comparison_vehicle_ids,
    highlighted_vehicle_id: lastUiState.highlighted_vehicle_id,
    open_modal: shouldOpenComparison ? 'comparison' : null,
    sort_option: lastUiState.sort_option,
    current_component: shouldOpenComparison ? 'ComparisonComponent' : routeUiState.current_component,
    visible_components: shouldOpenComparison
      ? [...new Set([...lastUiState.visible_components, 'ComparisonComponent'])]
      : lastUiState.visible_components,
  }
}

const readInitialPendingResume = () => {
  const pendingResume = readPendingSessionResume()
  return pendingResume?.withinTtl ? pendingResume : null
}

const normalizeBootstrapResumeSummary = (resumeGreeting: string) => {
  const [statement] = resumeGreeting.split(' - ')
  const trimmed = statement.trim().replace(/[?.!]$/, '')
  return `${trimmed}.`
}

const addUniqueResumeValue = (values: string[], nextValue: string | null | undefined) => {
  if (!nextValue || values.includes(nextValue)) {
    return
  }

  values.push(nextValue)
}

const addResumeFilterValues = (filtersApplied: Set<string>, filters: UIState['active_filters']) => {
  if (filters.body_style) {
    filtersApplied.add(filters.body_style)
  }

  if (filters.fuel) {
    filtersApplied.add(filters.fuel)
  }
}

const collectResumeActionState = (
  action: UIAction,
  vehicleIds: string[],
  comparedVehicleIds: Set<string>,
  filtersApplied: Set<string>,
) => {
  if (action.type === 'highlight_vehicle') {
    addUniqueResumeValue(vehicleIds, action.id)
    return false
  }

  if (action.type === 'update_vehicle_filters') {
    addResumeFilterValues(filtersApplied, action.filters)
    addUniqueResumeValue(vehicleIds, action.highlight_vehicle_id)
    for (const vehicleId of action.filters.ids ?? []) {
      addUniqueResumeValue(vehicleIds, vehicleId)
    }
    return false
  }

  if (action.type === 'compare_vehicles') {
    for (const vehicleId of action.vehicle_ids) {
      comparedVehicleIds.add(vehicleId)
      addUniqueResumeValue(vehicleIds, vehicleId)
    }
    return false
  }

  if (action.type === 'navigate' && action.url.startsWith('/vehicles/')) {
    addUniqueResumeValue(vehicleIds, action.url.replace('/vehicles/', ''))
    return false
  }

  return action.type === 'navigate' && action.url.startsWith('/us/en/build')
}

const buildBootstrapResumeExtract = (conversation: ConversationStateSnapshot): SessionSummaryExtract => {
  const vehicleIds: string[] = []
  const comparedVehicleIds = new Set<string>()
  const filtersApplied = new Set<string>()
  addUniqueResumeValue(vehicleIds, conversation.ui_state.selected_vehicle)
  addUniqueResumeValue(vehicleIds, conversation.ui_state.highlighted_vehicle_id)
  addResumeFilterValues(filtersApplied, conversation.ui_state.active_filters)

  for (const vehicleId of conversation.ui_state.comparison_vehicle_ids) {
    comparedVehicleIds.add(vehicleId)
    addUniqueResumeValue(vehicleIds, vehicleId)
  }

  let buildAndPriceStarted = false

  for (const action of conversation.last_actions) {
    if (collectResumeActionState(action, vehicleIds, comparedVehicleIds, filtersApplied)) {
      buildAndPriceStarted = true
    }
  }

  return {
    vehicleIds,
    comparedVehicleIds: [...comparedVehicleIds],
    filtersApplied: [...filtersApplied],
    buildAndPriceStarted,
    lastActivityTs: Date.now(),
  }
}

const buildBootstrapSessionResume = (conversation: ConversationStateSnapshot): SessionResumeData | null => {
  if (!conversation.resume_greeting) {
    return null
  }

  const hasStructuredRestoreData =
    conversation.last_actions.length > 0 ||
    conversation.ui_state.current_page !== HOME_ROUTE ||
    conversation.ui_state.comparison_vehicle_ids.length > 0 ||
    Boolean(conversation.ui_state.selected_vehicle) ||
    Boolean(conversation.ui_state.highlighted_vehicle_id)

  if (!hasStructuredRestoreData) {
    return null
  }

  return {
    summary: normalizeBootstrapResumeSummary(conversation.resume_greeting),
    extract: buildBootstrapResumeExtract(conversation),
    lastUiState: conversation.ui_state,
    lastActions: conversation.last_actions,
    withinTtl: true,
  }
}

type AuthResolvedOptions = {
  expectBootstrapResume?: boolean
}

function App() {
  const location = useLocation()
  const navigate = useNavigate()
  // Scraped catalog from the API; bundled static data until (or unless) it loads.
  const vehicles = useVehicles()
  const scrapedHeroSlides = useHeroSlides()
  const heroSlides = useMemo(() => withOfferSlide(scrapedHeroSlides, vehicles), [scrapedHeroSlides, vehicles])
  const initialPendingResume = readInitialPendingResume()
  const [conversationId, setConversationId] = useState<string | null>(null)
  const [uiState, setUiState] = useState<UIState>(() => buildInitialUiStateFromPathname(location.pathname))
  const [messages, setMessages] = useState<AgentMessage[]>(initialMessages)
  const [followUpSuggestions, setFollowUpSuggestions] = useState<string[]>(quickPrompts)
  // Active guided "quick questions" search, if any.
  const [guide, setGuide] = useState<GuideTurn | null>(null)
  const pinnedSuggestionsRef = useRef<{ key: string; suggestions: string[] } | null>(null)
  const [comparisonMessage, setComparisonMessage] = useState<string | null>(null)
  const [activeSpecView, setActiveSpecView] = useState<ActiveSpecView | null>(null)
  // Rows to highlight in the comparison view, tied to the vehicles they were asked about.
  const [comparisonFocus, setComparisonFocus] = useState<ActiveSpecView | null>(null)
  // Voice: server availability, mic status, mute preference and the reply being read aloud.
  const [voiceConfig, setVoiceConfig] = useState<VoiceConfigResponse | null>(null)
  const [voiceStatus, setVoiceStatus] = useState<VoiceInputStatus>('idle')
  const [voiceError, setVoiceError] = useState<string | null>(null)
  // Voice mode: the chat transcript is hidden and the assistant talks back and forth.
  const [isVoiceMode, setIsVoiceMode] = useState(false)
  const isVoiceModeRef = useRef(false)
  const voiceButtonRef = useRef<VoiceButtonHandle | null>(null)
  // Consecutive recordings with no clear speech: one automatic retry, then the user taps the mic.
  const voiceMissesRef = useRef(0)
  // True while the mic was opened by the conversation itself rather than a tap.
  const autoListenRef = useRef(false)
  const { playback, speak, stop: stopSpeaking } = useSpeechPlayback({
    serverVoice: voiceConfig?.enabled === true,
    // In voice mode the conversation continues: listen again once a reply has been spoken.
    // The short pause keeps the end of the reply (speaker echo) out of the next recording.
    onFinished: () => {
      if (!isVoiceModeRef.current || voiceMissesRef.current >= MAX_VOICE_MISSES) return
      globalThis.window.setTimeout(() => {
        if (!isVoiceModeRef.current) return
        autoListenRef.current = true
        voiceButtonRef.current?.startListening()
      }, AUTO_LISTEN_DELAY_MS)
    },
  })
  const voiceInputMode: VoiceInputMode =
    voiceConfig === null
      ? 'unavailable'
      : voiceConfig.enabled && isRecordingSupported()
        ? 'server'
        : isBrowserRecognitionSupported()
          ? 'browser'
          : 'unavailable'
  const canReadAloud = voiceConfig?.enabled === true || isBrowserSynthesisSupported()
  const [lastActions, setLastActions] = useState<UIAction[]>([])
  const [input, setInput] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isChatCollapsed, setIsChatCollapsed] = useState(true)
  const [isWelcomePopupOpen, setIsWelcomePopupOpen] = useState(false)
  const [apiStatus, setApiStatus] = useState<ApiStatus>({ state: 'checking' })
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null)
  const [bootstrapStatus, setBootstrapStatus] = useState<BootstrapStatus>('loading')
  const [sessionResume, setSessionResume] = useState<SessionResumeData | null>(initialPendingResume)
  const [isVehiclesMenuOpen, setIsVehiclesMenuOpen] = useState(false)
  const sessionResumeChoiceMadeRef = useRef(!initialPendingResume)
  const messageListRef = useRef<HTMLDivElement | null>(null)
  const vehicleSectionRef = useRef<HTMLElement | null>(null)
  const comparisonSectionRef = useRef<HTMLElement | null>(null)
  const vehiclesMenuRef = useRef<HTMLDivElement | null>(null)
  const savedChatScrollRef = useRef(0)
  const shouldRestoreScrollRef = useRef(false)
  const pendingScrollTargetRef = useRef<'vehicles' | 'comparison' | null>(null)
  const pendingScrollBehaviorRef = useRef<ScrollBehavior>('smooth')
  const conversationIdRef = useRef<string | null>(null)
  const uiStateRef = useRef(uiState)
  const lastActionsRef = useRef<UIAction[]>([])
  const persistedConversationPageRef = useRef<string>(uiState.current_page)
  const awaitingBootstrapResumeRef = useRef(false)
  const suppressBootstrapConversationRef = useRef(Boolean(initialPendingResume))
  const suppressWelcomePopupRef = useRef(Boolean(initialPendingResume) || readSuppressBootstrapHistory())
  const manualSyncTimeoutRef = useRef<number | null>(null)
  const pendingSyncRequestRef = useRef<SyncStateRequest | null>(null)
  // True while the user is talking to the assistant by voice (the last question was spoken).
  const voiceConversationRef = useRef(false)
  // Last lineup/grid state, restored by "Back to lineup" on a vehicle detail page.
  const lastBrowseUiStateRef = useRef<UIState | null>(null)
  // Set when the UI state was restored locally, so a late bootstrap response does not overwrite it.
  const preserveLocalUiStateRef = useRef(false)
  const lineupRestoredForKeyRef = useRef<string | null>(null)

  useEffect(() => {
    if (!uiState.current_page.startsWith('/vehicles/')) {
      lastBrowseUiStateRef.current = uiState
    }
  }, [uiState])

  useEffect(() => {
    void loadVehicleCatalog()
    void loadHeroSlides()
    void fetchVoiceConfig().then(setVoiceConfig)
  }, [])

  // Voice errors ("didn't catch that") clear themselves after a few seconds.
  useEffect(() => {
    if (!voiceError) return undefined
    const timer = globalThis.window.setTimeout(() => setVoiceError(null), 6000)
    return () => globalThis.window.clearTimeout(timer)
  }, [voiceError])

  // Any filter (including seats, drivetrain or a safety feature) switches from the landing hero to the grid.
  const isHomeView = uiState.current_page === '/us/en' && !hasActiveFilters(uiState.active_filters)

  const showVehicleView = !isHomeView || uiState.open_modal === 'comparison'
  const visibleVehicles = deriveVisibleVehicles(vehicles, uiState)
  const comparisonVehicles = vehicles.filter((vehicle) => uiState.comparison_vehicle_ids.includes(vehicle.id))
  const comparisonHighlightedSpecs =
    comparisonFocus &&
    comparisonFocus.vehicleIds.length === uiState.comparison_vehicle_ids.length &&
    comparisonFocus.vehicleIds.every((vehicleId) => uiState.comparison_vehicle_ids.includes(vehicleId))
      ? comparisonFocus.highlightedSpecs
      : []
  const specTableVehicles = activeSpecView ? findVehiclesByIds(activeSpecView.vehicleIds).slice(0, 3) : []
  const comparisonReady = canOpenComparison(uiState.comparison_vehicle_ids)
  const activeCategory = uiState.active_filters.body_style
  const isFutureVehiclesView = activeCategory === 'Future Vehicles'
  const vehicleViewTitle =
    activeCategory ??
    (showVehicleView ? (hasActiveFilters(uiState.active_filters) ? 'Filtered vehicles' : 'All vehicles') : 'Featured vehicles')
  const isDetailRoute = location.pathname.startsWith('/vehicles/')

  const queueManualSync = (payload: SyncStateRequest) => {
    pendingSyncRequestRef.current = payload

    if (manualSyncTimeoutRef.current !== null) {
      globalThis.window.clearTimeout(manualSyncTimeoutRef.current)
    }

    manualSyncTimeoutRef.current = globalThis.window.setTimeout(() => {
      manualSyncTimeoutRef.current = null
      const pendingPayload = pendingSyncRequestRef.current
      pendingSyncRequestRef.current = null

      if (!pendingPayload) {
        return
      }

      void fetchSyncState(pendingPayload)
        .then((syncResponse) => {
          conversationIdRef.current = syncResponse.conversation_id
          setConversationId(syncResponse.conversation_id)
        })
        .catch(() => undefined)
    }, MANUAL_SYNC_DELAY_MS)
  }

  const syncUiStateNow = (payload: SyncStateRequest) => {
    pendingSyncRequestRef.current = null

    if (manualSyncTimeoutRef.current !== null) {
      globalThis.window.clearTimeout(manualSyncTimeoutRef.current)
      manualSyncTimeoutRef.current = null
    }

    void fetchSyncState(payload)
      .then((syncResponse) => {
        conversationIdRef.current = syncResponse.conversation_id
        setConversationId(syncResponse.conversation_id)
      })
      .catch(() => undefined)
  }

  const commitLocalUiState = ({
    nextUiState,
    nextLastActions,
    syncAction,
    syncMode = 'debounced',
  }: {
    nextUiState: UIState
    nextLastActions: UIAction[]
    syncAction: UIAction | null
    syncMode?: 'debounced' | 'immediate'
  }) => {
    uiStateRef.current = nextUiState
    lastActionsRef.current = nextLastActions
    persistedConversationPageRef.current = nextUiState.current_page
    setUiState(nextUiState)
    setLastActions(nextLastActions)
    persistGuestResumeSnapshot(nextUiState, nextLastActions)

    if (bootstrapStatus !== 'ready') {
      return
    }

    const payload = {
      conversation_id: conversationIdRef.current ?? undefined,
      ui_action: normalizeSyncEventAction(syncAction),
      ui_state: nextUiState,
      last_actions: nextLastActions,
    }

    if (syncMode === 'immediate') {
      syncUiStateNow(payload)
      return
    }

    queueManualSync(payload)
  }

  const dispatchAssistantAction = (uiAction: UIAction | null) => {
    dispatchNavigationSideEffects({ uiAction, isDetailRoute, navigate })

    if (uiAction?.type !== 'compare_vehicles') {
      setComparisonMessage(null)
      setComparisonFocus(null)
    }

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

    // Log session events for later summarization
    if (uiAction?.type === 'update_vehicle_filters') {
      const filterLabel = uiAction.filters.body_style ?? uiAction.filters.fuel ?? 'filter'
      logSessionEvent(makeFilterAppliedEvent(filterLabel))
    } else if (
      uiAction?.type === 'navigate' &&
      typeof uiAction.url === 'string' &&
      uiAction.url.startsWith('/us/en/build')
    ) {
      logSessionEvent(makeBuildAndPriceStartedEvent())
    }

    const nextUiState = closeComparisonUnlessComparing(applyUiAction(uiStateRef.current, uiAction), uiAction)
    const nextLastActions = buildLastActions(lastActionsRef.current, uiAction)

    uiStateRef.current = nextUiState
    lastActionsRef.current = nextLastActions
    setUiState(nextUiState)
    setLastActions(nextLastActions)
    persistGuestResumeSnapshot(nextUiState, nextLastActions)
  }

  const handleToggleComparison = (vehicleId: string) => {
    setActiveSpecView(null)
    const result = toggleComparisonSelection(uiStateRef.current.comparison_vehicle_ids, vehicleId)
    setComparisonMessage(result.message)

    const wasAlreadyIn = uiStateRef.current.comparison_vehicle_ids.includes(vehicleId)
    logSessionEvent(
      wasAlreadyIn ? makeRemoveFromCompareEvent(vehicleId) : makeAddToCompareEvent(vehicleId),
    )

    const currentUiState = uiStateRef.current
    const shouldCloseComparison = currentUiState.open_modal === 'comparison' && !canOpenComparison(result.vehicleIds)
    const nextUiState = {
      ...currentUiState,
      comparison_vehicle_ids: result.vehicleIds,
      open_modal: shouldCloseComparison ? null : currentUiState.open_modal,
      current_component: shouldCloseComparison ? 'VehicleGrid' : currentUiState.current_component,
    }
    const syncAction = result.vehicleIds.length >= 2
      ? { type: 'compare_vehicles', vehicle_ids: result.vehicleIds } as const
      : null
    const nextLastActions = buildLastActions(lastActionsRef.current, syncAction)

    commitLocalUiState({
      nextUiState,
      nextLastActions,
      syncAction,
    })
  }

  const handleOpenComparison = () => {
    if (!comparisonReady) {
      return
    }

    setActiveSpecView(null)
    setComparisonFocus(null)
    setComparisonMessage(null)
    pendingScrollTargetRef.current = 'comparison'

    const uiAction = {
      type: 'compare_vehicles',
      vehicle_ids: uiStateRef.current.comparison_vehicle_ids,
    } as const
    const nextUiState = applyUiAction(uiStateRef.current, uiAction)
    const nextLastActions = buildLastActions(lastActionsRef.current, uiAction)

    commitLocalUiState({
      nextUiState,
      nextLastActions,
      syncAction: uiAction,
    })
  }

  const handleCloseComparison = () => {
    setActiveSpecView(null)
    setComparisonFocus(null)
    setComparisonMessage(null)
    const nextUiState = {
      ...uiStateRef.current,
      open_modal: null,
      current_component: 'VehicleGrid',
    }

    commitLocalUiState({
      nextUiState,
      nextLastActions: lastActionsRef.current,
      syncAction: null,
    })
  }

  const browseExperienceElement = (
    <BrowseExperience
      showVehicleView={showVehicleView}
      isFutureVehiclesView={isFutureVehiclesView}
      vehicleViewTitle={vehicleViewTitle}
      visibleVehicles={visibleVehicles}
      selectedComparisonVehicleIds={uiState.comparison_vehicle_ids}
      comparisonVehicles={comparisonVehicles}
      comparisonHighlightedSpecs={comparisonHighlightedSpecs}
      comparisonMessage={comparisonMessage}
      highlightedVehicleId={uiState.highlighted_vehicle_id}
      specTableVehicles={specTableVehicles}
      highlightedSpecs={activeSpecView?.highlightedSpecs ?? []}
      openModal={uiState.open_modal}
      vehicleSectionRef={vehicleSectionRef}
      comparisonSectionRef={comparisonSectionRef}
      canOpenComparison={comparisonReady}
      onOpenComparison={handleOpenComparison}
      onToggleComparison={handleToggleComparison}
      onCloseComparison={handleCloseComparison}
      homeHeroVideoUrl={HYUNDAI_HERO_VIDEO}
      homeHeroPosterUrl={HYUNDAI_HERO_POSTER}
      heroSlides={heroSlides}
    />
  )

  const hydrateFromBootstrap = (
    bootstrap: SessionBootstrapResponse,
    options?: { suppressConversationHistory?: boolean; suppressConversationState?: boolean },
  ) => {
    const suppressConversationHistory = options?.suppressConversationHistory ?? false
    const suppressConversationState = options?.suppressConversationState ?? false
    const shouldBuildBootstrapResume =
      awaitingBootstrapResumeRef.current &&
      bootstrap.auth.kind === 'authenticated' &&
      !suppressConversationHistory &&
      !suppressConversationState
    const bootstrapResume = shouldBuildBootstrapResume
      ? buildBootstrapSessionResume(bootstrap.conversation)
      : null

    awaitingBootstrapResumeRef.current = false

    // "Back to lineup" already restored the grid locally; keep it instead of the server's older copy.
    const keepLocalUiState = preserveLocalUiStateRef.current && !suppressConversationState && !bootstrapResume
    preserveLocalUiStateRef.current = false

    const nextUiState = keepLocalUiState
      ? uiStateRef.current
      : suppressConversationState || bootstrapResume
        ? buildInitialUiStateFromPathname(location.pathname)
        : reconcileBootstrapUiState(location.pathname, bootstrap.conversation.ui_state)
    const nextLastActions = keepLocalUiState
      ? lastActionsRef.current
      : suppressConversationState || bootstrapResume ? [] : bootstrap.conversation.last_actions

    conversationIdRef.current = bootstrap.conversation.conversation_id
    uiStateRef.current = nextUiState
    lastActionsRef.current = nextLastActions
    persistedConversationPageRef.current = keepLocalUiState || suppressConversationState || bootstrapResume
      ? nextUiState.current_page
      : bootstrap.conversation.ui_state.current_page

    if (bootstrapResume) {
      persistPendingSessionResume(bootstrapResume)
      sessionResumeChoiceMadeRef.current = false
      suppressWelcomePopupRef.current = true
      setIsWelcomePopupOpen(false)
    }

    setAuthStatus(bootstrap.auth)
    setConversationId(bootstrap.conversation.conversation_id)
    setMessages(suppressConversationHistory || bootstrapResume ? initialMessages : buildBootstrapMessages(bootstrap.conversation))
    setUiState(nextUiState)
    setLastActions(nextLastActions)
    setActiveSpecView(null)
    setSessionResume((current) => bootstrapResume ?? (suppressConversationState ? current : null))
  }

  const restoreBootstrapFallback = () => {
    const fallbackUiState = buildInitialUiStateFromPathname(location.pathname)

    conversationIdRef.current = null
    uiStateRef.current = fallbackUiState
    lastActionsRef.current = []
    persistedConversationPageRef.current = fallbackUiState.current_page
    setAuthStatus({ kind: 'guest', guest_session_id: '' })
    setConversationId(null)
    setMessages(initialMessages)
    setGuide(null)
    setUiState(fallbackUiState)
    setLastActions([])
    setActiveSpecView(null)
  }

  const refreshBootstrapState = async () => {
    const bootstrap = await fetchBootstrap()
    const shouldSuppressBootstrapHistory = readSuppressBootstrapHistory()
    const suppressConversationHistory =
      suppressBootstrapConversationRef.current ||
      Boolean(sessionResume && !sessionResumeChoiceMadeRef.current) ||
      shouldSuppressBootstrapHistory
    suppressBootstrapConversationRef.current = false
    hydrateFromBootstrap(bootstrap, {
      suppressConversationHistory,
      suppressConversationState: Boolean(sessionResume && !sessionResumeChoiceMadeRef.current),
    })
  }

  const handleLogout = async () => {
    try {
      await logout()
    } catch {
      // Ignore logout errors — clear state regardless.
    }
    // Reset to a fresh guest session then reload so the UI fully reflects guest state.
    clearGuestSessionEvents()
    clearPendingSessionResume()
    clearSuppressBootstrapHistory()
    awaitingBootstrapResumeRef.current = false
    suppressWelcomePopupRef.current = false
    setAuthStatus(null)
    setSessionResume(null)
    setMessages(initialMessages)
    setGuide(null)
    await refreshBootstrapState()
    globalThis.location.reload()
  }

  useEffect(() => {
    let cancelled = false

    const loadBootstrap = async () => {
      try {
        const bootstrap = await fetchBootstrap()
        if (cancelled) {
          return
        }

        const shouldSuppressBootstrapHistory = readSuppressBootstrapHistory()
        const suppressConversationHistory =
          suppressBootstrapConversationRef.current ||
          Boolean(sessionResume && !sessionResumeChoiceMadeRef.current) ||
          shouldSuppressBootstrapHistory
        suppressBootstrapConversationRef.current = false
        hydrateFromBootstrap(bootstrap, {
          suppressConversationHistory,
          suppressConversationState: Boolean(sessionResume && !sessionResumeChoiceMadeRef.current),
        })
      } catch {
        if (cancelled) {
          return
        }

        restoreBootstrapFallback()
      } finally {
        if (!cancelled) {
          setBootstrapStatus('ready')
        }
      }
    }

    void loadBootstrap()

    return () => {
      cancelled = true
    }
  }, [location.pathname])

  useEffect(() => {
    if (bootstrapStatus !== 'ready') {
      return
    }

    if (suppressWelcomePopupRef.current) {
      setIsWelcomePopupOpen(false)
      return
    }

    if (sessionResume && !sessionResumeChoiceMadeRef.current) {
      setIsWelcomePopupOpen(false)
      return
    }

    setIsWelcomePopupOpen(true)
  }, [bootstrapStatus, sessionResume])

  useEffect(() => {
    conversationIdRef.current = conversationId
  }, [conversationId])

  useEffect(() => {
    uiStateRef.current = uiState
  }, [uiState])

  useEffect(() => {
    lastActionsRef.current = lastActions
  }, [lastActions])

  useEffect(() => {
    if (!isVehiclesMenuOpen) {
      return undefined
    }

    const handlePointerDown = (event: PointerEvent) => {
      if (vehiclesMenuRef.current && !vehiclesMenuRef.current.contains(event.target as Node)) {
        setIsVehiclesMenuOpen(false)
      }
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsVehiclesMenuOpen(false)
      }
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isVehiclesMenuOpen])

  useEffect(() => {
    setIsVehiclesMenuOpen(false)
  }, [location.pathname])

  // "Back to lineup" restores the grid the user left, before the browser paints (no landing-page flash).
  useLayoutEffect(() => {
    const normalizedPathname = normalizePathnameForUiState(location.pathname)
    const restoreLineup = (location.state as { restoreLineup?: boolean } | null)?.restoreLineup === true
    if (
      bootstrapStatus !== 'ready' ||
      !restoreLineup ||
      normalizedPathname.startsWith('/vehicles/') ||
      !uiStateRef.current.current_page.startsWith('/vehicles/')
    ) {
      return
    }

    const uiAction = { type: 'navigate', url: normalizedPathname } as const
    lineupRestoredForKeyRef.current = location.key
    // Keep this local state if the bootstrap request (re-run on route change) returns later.
    preserveLocalUiStateRef.current = true
    pendingScrollTargetRef.current = 'vehicles'
    commitLocalUiState({
      nextUiState: buildLineupUiState(lastBrowseUiStateRef.current, uiStateRef.current),
      nextLastActions: buildLastActions(lastActionsRef.current, uiAction),
      syncAction: uiAction,
      syncMode: 'immediate',
    })
  }, [bootstrapStatus, location.pathname])

  useEffect(() => {
    if (bootstrapStatus !== 'ready') {
      return
    }

    const normalizedPathname = normalizePathnameForUiState(location.pathname)
    if (isAuthRoutePath(location.pathname)) {
      return
    }

    // Already handled by the "Back to lineup" layout effect above.
    if (lineupRestoredForKeyRef.current === location.key) {
      return
    }

    if (
      normalizedPathname === uiStateRef.current.current_page &&
      normalizedPathname === persistedConversationPageRef.current
    ) {
      return
    }

    const uiAction = { type: 'navigate', url: normalizedPathname } as const
    const nextUiState = buildRouteUiState(normalizedPathname, uiStateRef.current)
    const nextLastActions = buildLastActions(lastActionsRef.current, uiAction)

    if (!normalizedPathname.startsWith('/vehicles/')) {
      pendingScrollTargetRef.current = 'vehicles'
    } else {
      // Log a view_vehicle event for detail page visits
      const vehicleId = normalizedPathname.replace('/vehicles/', '')
      if (vehicleId) {
        logSessionEvent(makeViewVehicleEvent(vehicleId))
      }
    }

    commitLocalUiState({
      nextUiState,
      nextLastActions,
      syncAction: uiAction,
    })
  }, [bootstrapStatus, location.pathname])

  useEffect(() => {
    return () => {
      if (manualSyncTimeoutRef.current !== null) {
        globalThis.window.clearTimeout(manualSyncTimeoutRef.current)
      }
    }
  }, [])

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
    const pendingTarget = pendingScrollTargetRef.current
    if (!pendingTarget) {
      return
    }

    const target = pendingTarget === 'comparison' ? comparisonSectionRef.current : vehicleSectionRef.current
    if (target) {
      target.scrollIntoView({ behavior: pendingScrollBehaviorRef.current, block: 'start' })
    }

    pendingScrollTargetRef.current = null
    pendingScrollBehaviorRef.current = 'smooth'
  }, [uiState, comparisonVehicles.length])

  useEffect(() => {
    // Chips from a finished guide stay until the user changes the view.
    const pinned = pinnedSuggestionsRef.current
    if (pinned && pinned.key === suggestionPinKey(uiState)) {
      setFollowUpSuggestions((current) => (sameSuggestions(current, pinned.suggestions) ? current : pinned.suggestions))
      return
    }
    pinnedSuggestionsRef.current = null

    const nextSuggestions = buildContextualSuggestions({
      isDetailRoute,
      uiState,
      visibleVehicles,
      comparisonVehicles,
    })

    setFollowUpSuggestions((current) => (sameSuggestions(current, nextSuggestions) ? current : nextSuggestions))
  }, [comparisonVehicles, isDetailRoute, uiState, visibleVehicles])

  const collapseChat = () => {
    stopSpeaking()
    if (messageListRef.current) {
      savedChatScrollRef.current = messageListRef.current.scrollTop
    }

    setIsChatCollapsed(true)
  }

  const handleReadAloud = (message: AgentMessage, key: string) => {
    if (playback?.key === key) {
      stopSpeaking()
      return
    }
    void speak(buildSpokenReply(message.content), key)
  }

  const expandChat = () => {
    shouldRestoreScrollRef.current = true
    setIsChatCollapsed(false)
  }

  const dismissWelcomePopup = () => {
    setIsWelcomePopupOpen(false)
  }

  const tryWelcomePopup = () => {
    dismissWelcomePopup()
    expandChat()
  }

  const clearResumePromptForNewChat = () => {
    const resetUiState = buildFreshChatUiState()

    sessionResumeChoiceMadeRef.current = true
    clearGuestSessionEvents()
    clearPendingSessionResume()
    persistSuppressBootstrapHistory()
    suppressWelcomePopupRef.current = true
    setIsWelcomePopupOpen(false)
    setComparisonMessage(null)
    setSessionResume(null)
    setMessages(initialMessages)
    setGuide(null)
    setActiveSpecView(null)

    commitLocalUiState({
      nextUiState: resetUiState,
      nextLastActions: [],
      syncAction: null,
      syncMode: 'immediate',
    })

    if (normalizePathnameForUiState(location.pathname) !== HOME_ROUTE) {
      navigate(HOME_ROUTE)
    }

    return {
      resetUiState,
      resetLastActions: [] as UIAction[],
    }
  }

  const submitPrompt = async (prompt: string, inputSource: AgentTurnInputSource = FREE_TEXT_INPUT_SOURCE) => {
    if (bootstrapStatus !== 'ready' || isSubmitting) {
      return
    }

    const question = prompt.trim()
    if (!question) {
      return
    }

    const isSpoken = inputSource.type === 'voice'
    // Remembered so guide questions that follow are also read aloud.
    voiceConversationRef.current = isSpoken
    let guideToSpeak: GuideTurn | null = null
    const shouldTreatSubmitAsNewChat =
      inputSource.type !== 'category_button' &&
      Boolean(sessionResume && !sessionResumeChoiceMadeRef.current)
    const sessionSummary =
      shouldTreatSubmitAsNewChat || !sessionResume || sessionResumeChoiceMadeRef.current
        ? null
        : sessionResume.summary

    const resetConversationState = shouldTreatSubmitAsNewChat
      ? clearResumePromptForNewChat()
      : null

    if (!shouldTreatSubmitAsNewChat) {
      clearSuppressBootstrapHistory()
    }

    const requestUiState = resetConversationState?.resetUiState ?? uiStateRef.current
    const requestLastActions = resetConversationState?.resetLastActions ?? lastActionsRef.current

    suppressWelcomePopupRef.current = true
    setIsWelcomePopupOpen(false)

    setIsSubmitting(true)
    setInput('')
    setGuide(null)
    stopSpeaking()
    setVoiceError(null)
    setMessages((current) => [...current, { role: 'user', content: question, ...(isSpoken ? { inputMode: 'voice' as const } : {}) }])

    let content = ''
    let nextAction: UIAction | null = null
    let responseUsage: AgentUsage | null = null

    logSessionEvent(makeChatEvent('user', question))

    try {
      const response = await fetchAgentTurn({
        prompt: question,
        conversation_id: conversationIdRef.current ?? undefined,
        ui_state: requestUiState,
        last_actions: requestLastActions,
        input_source: inputSource,
        ...(sessionSummary ? { session_summary: sessionSummary } : {}),
      })
      conversationIdRef.current = response.conversation_id
      setConversationId(response.conversation_id)
      nextAction = response.ui_action
      const projectedState = applyUiAction(requestUiState, nextAction)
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
      content = response.guide
        ? response.response
        : buildAssistantReplyContent({
            responseText: response.response,
            intent: response.intent,
            uiAction: nextAction,
            suggestionVehicles:
              response.intent.vehicle_ids && response.intent.vehicle_ids.length > 0
                ? findVehiclesByIds(response.intent.vehicle_ids)
                : suggestionVehicles,
            preferredCollection: projectedState.active_filters.body_style,
          })
      if (response.guide?.step) {
        setGuide(response.guide)
        guideToSpeak = response.guide
      }
      const highlightedSpecs = response.highlighted_specs ?? []
      if (nextAction?.type === 'compare_vehicles') {
        // Comparison answers highlight rows inside the comparison view, not a separate spec table.
        setActiveSpecView(null)
        setComparisonFocus(
          highlightedSpecs.length > 0 ? { vehicleIds: nextAction.vehicle_ids, highlightedSpecs } : null,
        )
      } else {
        setActiveSpecView(
          highlightedSpecs.length > 0 && (response.intent.vehicle_ids?.length ?? 0) > 0
            ? {
                vehicleIds: response.intent.vehicle_ids?.slice(0, 3) ?? [],
                highlightedSpecs,
              }
            : null,
        )
      }
      responseUsage = response.usage
      setFollowUpSuggestions(
        response.guide?.step
          ? []
          : Array.isArray(response.suggestions) && response.suggestions.length > 0
            ? response.suggestions
            : quickPrompts,
      )
      if (apiStatus.state !== 'ready') {
        setApiStatus({ state: 'ready', provider: 'api', documentCount: 0 })
      }
    } catch (error) {
      try {
        const response = composeChatAnswer(question)
        content = formatVehicleSuggestionReply(
          response.summary,
          'Suggested vehicles',
          response.hits.map((hit) => hit.vehicle),
          requestUiState.active_filters.body_style,
        )
        const message = error instanceof Error ? error.message : 'Agent request failed'
        content = `${content}\n\nFalling back to local retrieval because the agent API failed: ${message}`
        responseUsage = {
          planner: 'local_fallback',
          input_tokens: null,
          output_tokens: null,
          estimated_cost_usd: null,
        }
        setActiveSpecView(null)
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
        setActiveSpecView(null)
        setApiStatus({ state: 'offline', message })
      }
    }

    logSessionEvent(makeChatEvent('assistant', content))
    const assistantMessageId = nextMessageId()
    setMessages((current) => [...current, { id: assistantMessageId, role: 'assistant', content, usage: responseUsage }])
    // The page updates first (same as typed questions); spoken questions also get a spoken answer.
    dispatchAssistantAction(nextAction)
    setIsSubmitting(false)
    if (isSpoken) {
      const spokenStep = guideToSpeak?.step ? spokenGuideStep(guideToSpeak.step) : ''
      void speak([buildSpokenReply(content), spokenStep].filter(Boolean).join(' '), assistantMessageId)
    }
  }

  const handleVoiceStart = useCallback(() => {
    // A tap on the mic starts a fresh attempt; automatic re-listening keeps counting misses.
    if (!autoListenRef.current) voiceMissesRef.current = 0
    autoListenRef.current = false
    stopSpeaking()
    setVoiceError(null)
    isVoiceModeRef.current = true
    setIsVoiceMode(true)
  }, [stopSpeaking])

  const exitVoiceMode = () => {
    isVoiceModeRef.current = false
    voiceMissesRef.current = 0
    setIsVoiceMode(false)
    stopSpeaking()
  }

  /** Voice-mode Stop: cut the reply short and hand the turn back to the user. */
  const interruptSpeaking = () => {
    stopSpeaking()
    voiceButtonRef.current?.startListening()
  }

  const voiceModePhase: VoiceWaveMode =
    voiceStatus === 'listening'
      ? 'listening'
      : playback?.phase === 'playing'
        ? 'speaking'
        : voiceStatus === 'transcribing' || isSubmitting || playback?.phase === 'loading'
          ? 'thinking'
          : 'idle'
  const voiceModeLabel =
    voiceModePhase === 'listening'
      ? 'Listening'
      : voiceModePhase === 'speaking'
        ? 'Speaking'
        : voiceModePhase === 'thinking'
          ? 'Thinking'
          : voiceError ?? 'Tap the mic to speak'
  const lastSpokenUtterance = [...messages].reverse().find((message) => message.role === 'user' && message.inputMode === 'voice')?.content

  const runGuideStep = async (state: GuideState) => {
    if (isSubmitting) {
      return
    }

    setIsSubmitting(true)
    try {
      const response = await fetchGuideStep({
        state,
        ui_state: uiStateRef.current,
        last_actions: lastActionsRef.current,
      })
      if (!response.guide?.step && response.suggestions.length > 0) {
        pinnedSuggestionsRef.current = {
          key: suggestionPinKey(applyUiAction(uiStateRef.current, response.ui_action)),
          suggestions: response.suggestions,
        }
      }
      dispatchAssistantAction(response.ui_action)
      const readAloud = voiceConversationRef.current
      if (response.guide?.step) {
        setGuide(response.guide)
        if (readAloud) void speak(spokenGuideStep(response.guide.step), 'guide-step')
      } else {
        // Finished: the recommendation becomes a normal chat message with follow-up chips.
        setGuide(null)
        logSessionEvent(makeChatEvent('assistant', response.response))
        const messageId = nextMessageId()
        setMessages((current) => [...current, { id: messageId, role: 'assistant', content: response.response, usage: null }])
        setFollowUpSuggestions(response.suggestions.length > 0 ? response.suggestions : quickPrompts)
        if (readAloud) void speak(buildSpokenReply(response.response), messageId)
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Guide request failed'
      setMessages((current) => [
        ...current,
        { role: 'assistant', content: `Sorry, I couldn't load the next question (${message}). Please try again.`, usage: null },
      ])
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleGuideAnswer = (values: string[], labels: string[]) => {
    if (!guide?.step) {
      return
    }
    logSessionEvent(makeChatEvent('user', labels.join(', ')))
    void runGuideStep({
      ...guide.state,
      answers: [...guide.state.answers, { questionId: guide.step.questionId, values }],
    })
  }

  const handleGuideBack = () => {
    if (!guide || guide.state.answers.length === 0) {
      return
    }
    void runGuideStep({ ...guide.state, answers: guide.state.answers.slice(0, -1) })
  }

  const handleGuideCancel = () => {
    const content = 'No problem. Ask me anything, or say "Guide me" to start the quick questions again.'
    const messageId = nextMessageId()
    setGuide(null)
    setFollowUpSuggestions(quickPrompts)
    setMessages((current) => [...current, { id: messageId, role: 'assistant', content, usage: null }])
    if (voiceConversationRef.current) void speak(content, messageId)
  }

  /** Spoken input: answers the open guide question if there is one, otherwise a normal chat turn. */
  const handleVoiceInput = (text: string) => {
    const step = guide?.step
    if (!step) {
      void submitPrompt(text, { type: 'voice' })
      return
    }

    voiceConversationRef.current = true
    stopSpeaking()
    setVoiceError(null)
    setMessages((current) => [...current, { role: 'user', content: text, inputMode: 'voice' }])
    const intent = matchGuideAnswer(text, step)
    if (intent?.kind === 'back') {
      handleGuideBack()
    } else if (intent?.kind === 'cancel') {
      handleGuideCancel()
    } else if (intent?.kind === 'answer') {
      const labels = intent.values.map((value) => step.options.find((option) => option.value === value)?.label ?? value)
      handleGuideAnswer(intent.values, labels)
    } else {
      setVoiceError("That didn't match an option. Say one of the choices, or tap it.")
      void speak(`Sorry, I didn't catch that. ${spokenGuideStep({ ...step, intro: '' })}`, 'guide-step')
    }
  }
  // The transcript arrives after an async request, so the stable callback always uses the latest handler.
  const voiceInputRef = useRef(handleVoiceInput)
  useLayoutEffect(() => {
    voiceInputRef.current = handleVoiceInput
  })
  const handleVoiceTranscript = useCallback((text: string) => {
    voiceMissesRef.current = 0
    voiceInputRef.current(text)
  }, [])

  // Unclear recordings get a spoken "please repeat", not just a line of text.
  const handleVoiceErrorLatest = (message: string) => {
    if (message !== VOICE_NOT_UNDERSTOOD) {
      setVoiceError(message)
      return
    }
    voiceMissesRef.current += 1
    // First miss: ask again and listen once more. Second miss: stop and leave it to the mic.
    const reply = voiceMissesRef.current >= MAX_VOICE_MISSES ? VOICE_TAP_TO_SPEAK : VOICE_NOT_UNDERSTOOD
    setVoiceError(voiceMissesRef.current >= MAX_VOICE_MISSES ? 'Tap the mic to speak' : reply)
    void speak(reply, 'voice-not-understood')
  }
  const voiceErrorRef = useRef(handleVoiceErrorLatest)
  useLayoutEffect(() => {
    voiceErrorRef.current = handleVoiceErrorLatest
  })
  const handleVoiceError = useCallback((message: string) => {
    voiceErrorRef.current(message)
  }, [])

  const handleAuthResolved = async (resumeData: SessionResumeData | null, options: AuthResolvedOptions = {}) => {
    const nextSessionResume = resumeData?.withinTtl ? resumeData : null

    awaitingBootstrapResumeRef.current = Boolean(options.expectBootstrapResume && !nextSessionResume)

    if (options.expectBootstrapResume) {
      clearGuestSessionEvents()
    }

    if (nextSessionResume) {
      persistPendingSessionResume(nextSessionResume)
    } else {
      clearPendingSessionResume()
    }

    suppressBootstrapConversationRef.current = Boolean(nextSessionResume)
    sessionResumeChoiceMadeRef.current = !nextSessionResume
    if (nextSessionResume || options.expectBootstrapResume) {
      const resetUiState = buildInitialUiStateFromPathname(HOME_ROUTE)

      pendingScrollTargetRef.current = null
      uiStateRef.current = resetUiState
      lastActionsRef.current = []
      setUiState(resetUiState)
      setLastActions([])
      setMessages(initialMessages)
    setGuide(null)
      setActiveSpecView(null)
      suppressWelcomePopupRef.current = true
      setIsWelcomePopupOpen(false)
    }
    setSessionResume(nextSessionResume)
  }

  const handleResumeContinue = () => {
    if (!sessionResume) {
      return
    }

    sessionResumeChoiceMadeRef.current = true
    const resumeDetailRoute = readResumeDetailRoute(sessionResume)
    const nextUiState = buildResumeUiState({
      pathname: location.pathname,
      currentUiState: uiStateRef.current,
      resumeData: sessionResume,
    })
    const nextLastActions = sessionResume.lastActions.length > 0
      ? sessionResume.lastActions
      : lastActionsRef.current

    pendingScrollTargetRef.current = nextUiState.open_modal === 'comparison' ? 'comparison' : 'vehicles'
    clearPendingSessionResume()
    persistSuppressBootstrapHistory()
    suppressWelcomePopupRef.current = true
    setIsWelcomePopupOpen(false)

    commitLocalUiState({
      nextUiState,
      nextLastActions,
      syncAction: null,
      syncMode: 'immediate',
    })

    if (
      resumeDetailRoute &&
      normalizePathnameForUiState(location.pathname) !== resumeDetailRoute
    ) {
      navigate(resumeDetailRoute)
    }

    setActiveSpecView(null)
    setSessionResume(null)
  }

  const handleResumeNewChat = () => {
    clearResumePromptForNewChat()
  }

  const handleCategoryShortcut = (category: (typeof categories)[number]) => {
    void submitPrompt(buildCategoryPrompt(category), {
      type: 'category_button',
      category,
    })
  }

  const handleHeaderCategorySelect = (category: (typeof categories)[number]) => {
    setIsVehiclesMenuOpen(false)
    setIsWelcomePopupOpen(false)
    setActiveSpecView(null)
    setComparisonMessage(null)

    const uiAction = {
      type: 'navigate',
      url: categoryRouteByName[category],
    } as const
    const nextUiState = applyUiAction(uiStateRef.current, uiAction)
    const nextLastActions = buildLastActions(lastActionsRef.current, uiAction)

    pendingScrollTargetRef.current = 'vehicles'
    pendingScrollBehaviorRef.current = 'auto'
    dispatchNavigationSideEffects({ uiAction, isDetailRoute, navigate })
    commitLocalUiState({
      nextUiState,
      nextLastActions,
      syncAction: uiAction,
    })
  }

  const handleHomeNavigation = () => {
    setIsVehiclesMenuOpen(false)
    setIsWelcomePopupOpen(false)
    setActiveSpecView(null)
    setComparisonMessage(null)

    const isAlreadyShowingHomeHero = location.pathname === '/' && !showVehicleView && !isDetailRoute
    if (isAlreadyShowingHomeHero) {
      return
    }

    const uiAction = {
      type: 'navigate',
      url: HOME_ROUTE,
    } as const
    const nextUiState = applyUiAction(uiStateRef.current, uiAction)
    const nextLastActions = buildLastActions(lastActionsRef.current, uiAction)

    pendingScrollTargetRef.current = null

    if (location.pathname !== '/') {
      navigate('/')
    }

    commitLocalUiState({
      nextUiState,
      nextLastActions,
      syncAction: uiAction,
      syncMode: 'immediate',
    })
  }

  const renderBrandHomeButton = () => (
    <button
      type="button"
      className="brand-home-button"
      aria-label="Go to Hyundai home"
      onClick={handleHomeNavigation}
    >
      <img src={hyundaiHeaderLogo} alt="Hyundai" className="brand-logo-image" />
    </button>
  )

  const renderHeader = (disabled: boolean) => (
    <header className="site-header">
      <div className="brand-lockup">{renderBrandHomeButton()}</div>
      <div className="header-actions">
        <nav aria-label="Primary">
          {primaryNav.map((item) => (
            item === 'Vehicles' ? (
              <div key={item} className="site-nav-dropdown" ref={vehiclesMenuRef}>
                <button
                  type="button"
                  className={`site-nav-link site-nav-link--button site-nav-link--active${isVehiclesMenuOpen ? ' site-nav-link--open' : ''}`}
                  aria-haspopup="menu"
                  aria-expanded={isVehiclesMenuOpen}
                  disabled={disabled}
                  onClick={() => setIsVehiclesMenuOpen((current) => !current)}
                >
                  {item}
                </button>

                {isVehiclesMenuOpen && !disabled ? (
                  <div className="site-nav-dropdown-menu" role="menu" aria-label="Vehicle categories">
                    {categories.map((category) => (
                      <button
                        key={category}
                        type="button"
                        className="site-nav-dropdown-item"
                        role="menuitem"
                        onClick={() => handleHeaderCategorySelect(category)}
                      >
                        {category}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : (
              <a href="https://www.hyundaiusa.com/us/en" key={item} className="site-nav-link">
                {item}
              </a>
            )
          ))}
        </nav>
        <ProfileMenu auth={authStatus} disabled={disabled} onLogout={() => void handleLogout()} />
      </div>
    </header>
  )

  // Auth pages render standalone — no app shell, no chat panel, no popup.
  if (location.pathname === '/login') {
    return <LoginPage onAuthResolved={handleAuthResolved} />
  }
  if (location.pathname === '/signup') {
    return <SignupPage onAuthResolved={handleAuthResolved} />
  }

  if (bootstrapStatus === 'loading') {
    return (
      <div className={`app-shell ${isChatCollapsed ? 'chat-collapsed' : 'chat-expanded'}`}>
        {renderHeader(true)}

        <main className="layout">
          <section className="experience-panel experience-panel--home" aria-label="Loading vehicle experience">
            <section className="hero-home hero-home--expanded">
              <div className="hero-content">
                <p className="eyebrow">Restoring your session</p>
                <h1>Loading your Hyundai experience.</h1>
                <p className="hero-copy">We&apos;re restoring your latest chat and browsing state before the assistant becomes interactive.</p>
              </div>
            </section>
          </section>

          <aside className={`chat-panel ${isChatCollapsed ? 'collapsed' : 'expanded'}`} aria-label="HeyHyundai chatbot clone loading state">
            <div className="chat-header">
              <h2>Ask HeyHyundai</h2>
            </div>
            <div className="message-list" aria-live="polite">
              <div className="message-row assistant">
                <div className="message assistant thinking-indicator" aria-label="Loading saved conversation">
                  <span>Loading saved conversation</span>
                  <span className="thinking-dots" aria-hidden="true">
                    <span />
                    <span />
                    <span />
                  </span>
                </div>
              </div>
            </div>
          </aside>
        </main>
      </div>
    )
  }

  return (
    <div className={`app-shell ${isChatCollapsed ? 'chat-collapsed' : 'chat-expanded'}`}>
      {renderHeader(bootstrapStatus !== 'ready')}

      <main className={`layout ${!showVehicleView && !isDetailRoute ? 'layout--home' : ''}`}>
        <section className={`experience-panel ${!showVehicleView && !isDetailRoute ? 'experience-panel--home' : ''}`}>
          <Routes>
            {browseRoutePaths.map((path) => (
              <Route key={path} path={path} element={browseExperienceElement} />
            ))}
            <Route path="/vehicles/:id" element={<VehicleDetailPage vehicles={vehicles} />} />
          </Routes>
        </section>

        <aside
          className={`chat-panel ${isChatCollapsed ? 'collapsed' : 'expanded'} ${isVoiceMode ? 'chat-panel--voice' : ''}`}
          aria-label="HeyHyundai chatbot clone"
        >
          <div className="chat-header">
            <div className="chat-header__identity">
              <span className="chat-avatar chat-avatar--header" aria-hidden="true">
                <MessageCircle size={16} strokeWidth={2.1} />
              </span>
              <div className="chat-header__titles">
                <h2>Ask HeyHyundai</h2>
                <p className="chat-header__status" role="status">
                  <span className={`chat-status-dot ${apiStatus.state === 'offline' ? 'is-offline' : ''} ${voiceStatus === 'listening' ? 'is-listening' : ''}`} aria-hidden="true" />
                  {voiceStatus === 'listening'
                    ? 'Listening…'
                    : voiceStatus === 'transcribing'
                      ? 'Transcribing…'
                      : isSubmitting
                        ? 'Typing…'
                        : playback
                          ? 'Speaking…'
                          : apiStatus.state === 'offline'
                            ? 'Limited mode'
                            : 'Hyundai virtual assistant'}
                </p>
              </div>
            </div>
            <div className="chat-header__actions">
              {isVoiceMode ? (
                <button
                  type="button"
                  className="chat-header__icon-button"
                  onClick={exitVoiceMode}
                  aria-label="Show the chat"
                  title="Show the chat"
                >
                  <MessageSquareText size={18} strokeWidth={2} />
                </button>
              ) : null}
              <button type="button" className="chat-close" onClick={collapseChat} aria-label="Collapse chatbot">
                <X size={18} strokeWidth={2} />
              </button>
            </div>
          </div>

          {apiStatus.state === 'offline' ? <p className="chat-note">{apiStatus.message}</p> : null}

          {isVoiceMode ? (
            <section className="voice-stage" aria-label="Voice conversation">
              {lastSpokenUtterance ? (
                <p className="voice-stage__utterance" key={lastSpokenUtterance}>
                  {lastSpokenUtterance}
                </p>
              ) : (
                <p className="voice-stage__hint">Ask about models, prices, offers, or say "Guide me".</p>
              )}
              <VoiceWave mode={voiceModePhase} className="voice-stage__wave" />
              <div className="voice-stage__controls">
                {playback ? (
                  <button type="button" className="voice-stage__stop" onClick={interruptSpeaking}>
                    Stop
                  </button>
                ) : null}
              </div>
            </section>
          ) : null}

          <div className="message-list" ref={messageListRef} aria-live="polite">
            {sessionResume ? (
              <ResumePrompt
                resumeData={sessionResume}
                onContinue={handleResumeContinue}
                onNewChat={handleResumeNewChat}
              />
            ) : null}
            {messages.map((message, index) => (
              <div key={`${message.role}-${index}`}>
                <div className={`message-row ${message.role}`}>
                  <div className="message-stack">
                    <div
                      className={`message ${message.role} message-animate ${index === 0 && message.role === 'assistant' ? 'welcome-bubble' : ''}`}
                    >
                      {message.inputMode === 'voice' ? (
                        <span className="message-voice-badge" title="Sent by voice">
                          <Mic size={11} strokeWidth={2.4} aria-hidden="true" />
                          <span className="visually-hidden">Sent by voice: </span>
                        </span>
                      ) : null}
                      {message.content}
                    </div>
                    {message.role === 'assistant' && index > 0 && canReadAloud ? (() => {
                      const key = message.id ?? `message-${index}`
                      const isActive = playback?.key === key
                      return (
                        <button
                          type="button"
                          className={`message-read-aloud ${isActive ? 'is-active' : ''}`}
                          onClick={() => handleReadAloud(message, key)}
                          aria-label={isActive ? 'Stop reading aloud' : 'Read aloud'}
                          title={isActive ? 'Stop reading aloud' : 'Read aloud'}
                        >
                          {isActive ? <Square size={10} strokeWidth={0} fill="currentColor" aria-hidden="true" /> : <Volume2 size={13} strokeWidth={2.2} aria-hidden="true" />}
                          <span>{isActive ? (playback?.phase === 'loading' ? 'Preparing…' : 'Stop') : 'Listen'}</span>
                        </button>
                      )
                    })() : null}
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
                      <button
                        type="button"
                        className="chat-category-guide"
                        onClick={() => void submitPrompt(GUIDE_ME_PROMPT)}
                        title="Answer a few quick questions and get a recommendation"
                      >
                        <Compass size={13} strokeWidth={2.2} aria-hidden="true" />
                        Guide me
                      </button>
                      {categories.map((category) => {
                        const CategoryIcon = categoryIcons[category] ?? Car
                        return (
                          <button
                            key={category}
                            type="button"
                            className={category === activeCategory ? 'active' : ''}
                            onClick={() => handleCategoryShortcut(category)}
                          >
                            <CategoryIcon size={13} strokeWidth={2} aria-hidden="true" />
                            {category}
                          </button>
                        )
                      })}
                    </div>
                  </section>
                ) : null}
              </div>
            ))}
            {guide?.step ? (
              <GuideCard
                key={`${guide.step.questionId}-${guide.state.answers.length}`}
                guide={guide}
                disabled={isSubmitting}
                onAnswer={handleGuideAnswer}
                onBack={handleGuideBack}
                onCancel={handleGuideCancel}
              />
            ) : null}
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

          {guide?.step ? null : (
            <PromptSuggestions prompts={followUpSuggestions} onSelect={(prompt) => void submitPrompt(prompt)} />
          )}

          {voiceError ? (
            <p className="voice-error" role="alert">
              {voiceError}
            </p>
          ) : null}

          <label className="composer" htmlFor="chat-input">
            <div className="composer-shell">
              <VoiceButton
                ref={voiceButtonRef}
                showInlineWave={!isVoiceMode}
                mode={voiceInputMode}
                disabled={isSubmitting || bootstrapStatus !== 'ready'}
                onStart={handleVoiceStart}
                onStatusChange={setVoiceStatus}
                onTranscript={handleVoiceTranscript}
                onError={handleVoiceError}
              />
              {isVoiceMode ? (
                <div className="voice-bar" role="status" aria-live="polite">
                  <span className={`voice-bar__label voice-bar__label--${voiceModePhase}`}>{voiceModeLabel}</span>
                  <VoiceWave mode={voiceModePhase} compact className="voice-bar__wave" />
                </div>
              ) : (
              <>
              <textarea
                id="chat-input"
                rows={1}
                value={input}
                onChange={(event) => {
                  setInput(event.target.value)
                  if (playback) stopSpeaking()
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault()
                    void submitPrompt(input)
                  }
                }}
                placeholder={voiceStatus === 'listening' ? 'Listening… pause to send' : voiceStatus === 'transcribing' ? 'Transcribing…' : 'Chat with HeyHyundai'}
                aria-label="Chat with HeyHyundai"
              />
              <button
                type="button"
                className={`composer-send ${input.trim() ? 'is-ready' : ''}`}
                onClick={() => void submitPrompt(input)}
                disabled={isSubmitting}
                aria-label="Send message"
              >
                <ArrowUp size={16} strokeWidth={2.4} />
              </button>
              </>
              )}
            </div>
          </label>
        </aside>

        <button
          type="button"
          className={`chat-fab ${isChatCollapsed ? 'visible' : 'hidden'}`}
          onClick={expandChat}
          aria-label="Open HeyHyundai"
        >
          <MessageCircle size={20} strokeWidth={2.1} />
          <span className="chat-fab__pulse" aria-hidden="true" />
        </button>
      </main>

      <WelcomePopup
        open={isWelcomePopupOpen}
        onTryItOut={tryWelcomePopup}
        onDismiss={dismissWelcomePopup}
      />
    </div>
  )
}

export default App
