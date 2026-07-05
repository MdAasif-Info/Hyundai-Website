import { describe, expect, it, vi } from 'vitest'
import { dispatchNavigationSideEffects } from './actionDispatch'

describe('dispatchNavigationSideEffects', () => {
  it('navigates to the action url for navigate actions', () => {
    const navigate = vi.fn()

    dispatchNavigationSideEffects({
      uiAction: { type: 'navigate', url: '/vehicles/tucson-hybrid-2026' },
      isDetailRoute: false,
      navigate,
    })

    expect(navigate).toHaveBeenCalledWith('/vehicles/tucson-hybrid-2026')
    expect(navigate).toHaveBeenCalledTimes(1)
  })

  it('prefers the navigate action url even when already on a detail route', () => {
    const navigate = vi.fn()

    dispatchNavigationSideEffects({
      uiAction: { type: 'navigate', url: '/vehicles/tucson-hybrid-2026' },
      isDetailRoute: true,
      navigate,
    })

    expect(navigate).toHaveBeenCalledWith('/vehicles/tucson-hybrid-2026')
    expect(navigate).not.toHaveBeenCalledWith('/')
    expect(navigate).toHaveBeenCalledTimes(1)
  })

  it('returns to the lineup for non-navigate actions initiated from a detail route', () => {
    const navigate = vi.fn()

    dispatchNavigationSideEffects({
      uiAction: { type: 'update_vehicle_filters', filters: { body_style: 'SUVs' } },
      isDetailRoute: true,
      navigate,
    })

    expect(navigate).toHaveBeenCalledWith('/')
    expect(navigate).toHaveBeenCalledTimes(1)
  })

  it('does nothing when there is no action to dispatch', () => {
    const navigate = vi.fn()

    dispatchNavigationSideEffects({
      uiAction: null,
      isDetailRoute: true,
      navigate,
    })

    expect(navigate).not.toHaveBeenCalled()
  })
})