// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { HeroSlide } from '../../shared/hero'
import { HeroCarousel } from './HeroCarousel'

const slide = (id: string, overrides: Partial<HeroSlide> = {}): HeroSlide => ({
  id,
  variant: 'standard',
  eyebrow: null,
  headline: `Slide ${id}`,
  subhead: null,
  body: null,
  offers: [],
  ctaLabel: 'Learn more',
  ctaHref: 'https://www.hyundaiusa.com/us/en/suvs',
  desktopImageUrl: `https://img.example/${id}.webp`,
  mobileImageUrl: null,
  legal: null,
  ...overrides,
})

const renderCarousel = (slides: HeroSlide[]) =>
  render(
    <MemoryRouter>
      <HeroCarousel slides={slides} />
    </MemoryRouter>,
  )

const activeSlideLabel = () => document.querySelector('.hero-slide.is-active')?.getAttribute('aria-label')

describe('HeroCarousel', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('advances automatically and stops when paused', () => {
    renderCarousel([slide('a'), slide('b'), slide('c')])
    expect(activeSlideLabel()).toBe('1 of 3')

    act(() => {
      vi.advanceTimersByTime(4000)
    })
    expect(activeSlideLabel()).toBe('2 of 3')

    fireEvent.click(screen.getByRole('button', { name: 'Pause slideshow' }))
    act(() => {
      vi.advanceTimersByTime(12000)
    })
    expect(activeSlideLabel()).toBe('2 of 3')
  })

  it('navigates with the controls and wraps around', () => {
    renderCarousel([slide('a'), slide('b')])

    fireEvent.click(screen.getByRole('button', { name: 'Previous slide' }))
    expect(activeSlideLabel()).toBe('2 of 2')

    fireEvent.click(screen.getByRole('button', { name: 'Go to slide 1' }))
    expect(activeSlideLabel()).toBe('1 of 2')
  })

  it('renders offer figures, in-app links and external links', () => {
    renderCarousel([
      slide('offer', { variant: 'offer', offers: [{ amount: '0%', details: 'APR financing' }], ctaLabel: 'View offers', ctaHref: '/vehicles/tucson-2026#offers' }),
      slide('ext', { ctaLabel: 'See SUVs' }),
    ])

    expect(screen.getByText('0%')).toBeTruthy()
    expect(screen.getByText('View offers').getAttribute('href')).toBe('/vehicles/tucson-2026#offers')
    expect(screen.getByText('See SUVs', { selector: 'a' }).getAttribute('target')).toBe('_blank')
  })
})
