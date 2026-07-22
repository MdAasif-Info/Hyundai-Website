export const HEYHYUNDAI_WELCOME_SEEN_STORAGE_KEY = 'heyhyundai_welcome_seen'

export const hasSeenHeyHyundaiWelcome = () => {
  if (globalThis.window === undefined) {
    return true
  }

  return globalThis.window.localStorage.getItem(HEYHYUNDAI_WELCOME_SEEN_STORAGE_KEY) === 'true'
}

export const markHeyHyundaiWelcomeSeen = () => {
  if (globalThis.window === undefined) {
    return
  }

  globalThis.window.localStorage.setItem(HEYHYUNDAI_WELCOME_SEEN_STORAGE_KEY, 'true')
}