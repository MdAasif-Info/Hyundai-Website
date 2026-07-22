// @vitest-environment jsdom
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ResumePrompt } from './ResumePrompt'
import type { SessionResumeData } from '../../shared/sessionEvents'

afterEach(cleanup)

const makeResumeData = (overrides: Partial<SessionResumeData> = {}): SessionResumeData => ({
  summary: 'You seemed interested in the TUCSON Hybrid.',
  extract: {
    vehicleIds: ['tucson-2026'],
    comparedVehicleIds: [],
    filtersApplied: ['SUVs'],
    buildAndPriceStarted: false,
    lastActivityTs: Date.now() - 1000 * 60 * 30, // 30 min ago
  },
  lastUiState: null,
  lastActions: [],
  withinTtl: true,
  ...overrides,
})

describe('ResumePrompt', () => {
  it('renders the summary sentence', () => {
    render(<ResumePrompt resumeData={makeResumeData()} onContinue={vi.fn()} onNewChat={vi.fn()} />)
    expect(screen.getByText(/TUCSON Hybrid/)).toBeTruthy()
  })

  it('renders the follow-up question', () => {
    render(<ResumePrompt resumeData={makeResumeData()} onContinue={vi.fn()} onNewChat={vi.fn()} />)
    expect(screen.getByText(/continue looking for that/)).toBeTruthy()
  })

  it('calls onContinue when "Continue looking" is clicked', () => {
    const onContinue = vi.fn()
    render(<ResumePrompt resumeData={makeResumeData()} onContinue={onContinue} onNewChat={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /continue looking/i }))
    expect(onContinue).toHaveBeenCalledOnce()
  })

  it('calls onNewChat when "New chat" is clicked', () => {
    const onNewChat = vi.fn()
    render(<ResumePrompt resumeData={makeResumeData()} onContinue={vi.fn()} onNewChat={onNewChat} />)
    fireEvent.click(screen.getByRole('button', { name: /new chat/i }))
    expect(onNewChat).toHaveBeenCalledOnce()
  })

  it('renders nothing when withinTtl is false', () => {
    const { container } = render(
      <ResumePrompt
        resumeData={makeResumeData({ withinTtl: false })}
        onContinue={vi.fn()}
        onNewChat={vi.fn()}
      />,
    )
    expect(container.firstChild).toBeNull()
  })

  it('has accessible region label', () => {
    render(<ResumePrompt resumeData={makeResumeData()} onContinue={vi.fn()} onNewChat={vi.fn()} />)
    expect(screen.getByRole('region', { name: /resume previous session/i })).toBeTruthy()
  })
})
