import { describe, expect, it } from 'vitest'
import {
  buildRuleBasedSummarySentence,
  extractSessionSummary,
} from './sessionSummarizer'
import type { SessionEvent } from '../../shared/sessionEvents'

// ─── extractSessionSummary ────────────────────────────────────────────────────

describe('extractSessionSummary', () => {
  it('returns empty extract for empty event log', () => {
    const result = extractSessionSummary([])
    expect(result.vehicleIds).toEqual([])
    expect(result.comparedVehicleIds).toEqual([])
    expect(result.filtersApplied).toEqual([])
    expect(result.buildAndPriceStarted).toBe(false)
    expect(result.lastActivityTs).toBe(0)
  })

  it('ranks most-viewed vehicle first', () => {
    const events: SessionEvent[] = [
      { type: 'ui_action', action: 'view_vehicle', target: 'tucson-2026', ts: 1000 },
      { type: 'ui_action', action: 'view_vehicle', target: 'kona-2026', ts: 2000 },
      { type: 'ui_action', action: 'view_vehicle', target: 'tucson-2026', ts: 3000 },
      { type: 'ui_action', action: 'view_vehicle', target: 'tucson-2026', ts: 4000 },
    ]
    const result = extractSessionSummary(events)
    expect(result.vehicleIds[0]).toBe('tucson-2026')
    expect(result.vehicleIds).toContain('kona-2026')
  })

  it('tracks add_to_compare correctly', () => {
    const events: SessionEvent[] = [
      { type: 'ui_action', action: 'add_to_compare', target: 'tucson-2026', ts: 1000 },
      { type: 'ui_action', action: 'add_to_compare', target: 'santa-fe-2026', ts: 2000 },
    ]
    const result = extractSessionSummary(events)
    expect(result.comparedVehicleIds).toContain('tucson-2026')
    expect(result.comparedVehicleIds).toContain('santa-fe-2026')
  })

  it('remove_from_compare cancels a prior add', () => {
    const events: SessionEvent[] = [
      { type: 'ui_action', action: 'add_to_compare', target: 'tucson-2026', ts: 1000 },
      { type: 'ui_action', action: 'add_to_compare', target: 'kona-2026', ts: 2000 },
      { type: 'ui_action', action: 'remove_from_compare', target: 'kona-2026', ts: 3000 },
    ]
    const result = extractSessionSummary(events)
    expect(result.comparedVehicleIds).toContain('tucson-2026')
    expect(result.comparedVehicleIds).not.toContain('kona-2026')
  })

  it('collects distinct filters applied', () => {
    const events: SessionEvent[] = [
      { type: 'ui_action', action: 'filter_applied', target: 'SUVs', ts: 1000 },
      { type: 'ui_action', action: 'filter_applied', target: 'Hybrid and EV', ts: 2000 },
      { type: 'ui_action', action: 'filter_applied', target: 'SUVs', ts: 3000 }, // duplicate
    ]
    const result = extractSessionSummary(events)
    expect(result.filtersApplied).toEqual(['SUVs', 'Hybrid and EV'])
  })

  it('detects build_and_price_started', () => {
    const events: SessionEvent[] = [
      { type: 'ui_action', action: 'build_and_price_started', target: '', ts: 5000 },
    ]
    expect(extractSessionSummary(events).buildAndPriceStarted).toBe(true)
  })

  it('ignores chat events for extraction', () => {
    const events: SessionEvent[] = [
      { type: 'chat', role: 'user', text: 'Show me SUVs', ts: 1000 },
      { type: 'chat', role: 'assistant', text: 'Here are the SUVs.', ts: 2000 },
    ]
    const result = extractSessionSummary(events)
    expect(result.vehicleIds).toEqual([])
    expect(result.filtersApplied).toEqual([])
  })

  it('tracks lastActivityTs as the highest ts', () => {
    const events: SessionEvent[] = [
      { type: 'ui_action', action: 'view_vehicle', target: 'venue-2026', ts: 1000 },
      { type: 'ui_action', action: 'filter_applied', target: 'SUVs', ts: 9000 },
      { type: 'ui_action', action: 'view_vehicle', target: 'tucson-2026', ts: 5000 },
    ]
    expect(extractSessionSummary(events).lastActivityTs).toBe(9000)
  })
})

// ─── buildRuleBasedSummarySentence ────────────────────────────────────────────

describe('buildRuleBasedSummarySentence', () => {
  it('returns a generic sentence for empty extract', () => {
    const sentence = buildRuleBasedSummarySentence({
      vehicleIds: [],
      comparedVehicleIds: [],
      filtersApplied: [],
      buildAndPriceStarted: false,
      lastActivityTs: 0,
    })
    expect(sentence).toContain("exploring Hyundai")
  })

  it('includes filter category when present', () => {
    const sentence = buildRuleBasedSummarySentence({
      vehicleIds: [],
      comparedVehicleIds: [],
      filtersApplied: ['SUVs'],
      buildAndPriceStarted: false,
      lastActivityTs: 1000,
    })
    expect(sentence).toContain('SUVs')
  })

  it('includes top vehicles when present', () => {
    const sentence = buildRuleBasedSummarySentence({
      vehicleIds: ['tucson-2026', 'kona-2026'],
      comparedVehicleIds: [],
      filtersApplied: [],
      buildAndPriceStarted: false,
      lastActivityTs: 1000,
    })
    // The rule-based sentence uses vehicle model names (from hyundaiData), not IDs
    expect(sentence).toContain('TUCSON')
  })

  it('mentions comparison when 2+ vehicles compared', () => {
    const sentence = buildRuleBasedSummarySentence({
      vehicleIds: [],
      comparedVehicleIds: ['tucson-2026', 'santa-fe-2026'],
      filtersApplied: [],
      buildAndPriceStarted: false,
      lastActivityTs: 1000,
    })
    expect(sentence.toLowerCase()).toContain('compar')
  })

  it('mentions Build & Price when started', () => {
    const sentence = buildRuleBasedSummarySentence({
      vehicleIds: [],
      comparedVehicleIds: [],
      filtersApplied: [],
      buildAndPriceStarted: true,
      lastActivityTs: 1000,
    })
    expect(sentence).toContain('Build')
  })
})
