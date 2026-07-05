import type { UIAction } from '../../shared/agent'

type DispatchNavigationSideEffectsArgs = {
  uiAction: UIAction | null
  isDetailRoute: boolean
  navigate: (url: string) => void
}

export const dispatchNavigationSideEffects = ({
  uiAction,
  isDetailRoute,
  navigate,
}: DispatchNavigationSideEffectsArgs) => {
  if (uiAction?.type === 'navigate') {
    navigate(uiAction.url)
    return
  }

  if (isDetailRoute && uiAction) {
    navigate('/')
  }
}