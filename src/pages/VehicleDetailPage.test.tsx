import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { vehicles } from '../data/hyundaiData'
import { VehicleDetailPage } from './VehicleDetailPage'

const renderVehicleDetailPage = (vehicleId: string) =>
  renderToStaticMarkup(
    <MemoryRouter initialEntries={[`/vehicles/${vehicleId}`]}>
      <Routes>
        <Route path="/vehicles/:id" element={<VehicleDetailPage vehicles={vehicles} />} />
      </Routes>
    </MemoryRouter>,
  )

describe('VehicleDetailPage variants', () => {
  it('groups all Tucson variants by their shared baseModelId on the detail page', () => {
    const tucsonVariants = vehicles.filter((vehicle) => vehicle.baseModelId === 'tucson')

    expect(tucsonVariants.map((vehicle) => vehicle.model)).toEqual([
      'TUCSON Hybrid',
      'TUCSON Plug-in Hybrid',
      'TUCSON',
    ])

    expect(new Set(tucsonVariants.map((vehicle) => vehicle.baseModelId))).toEqual(new Set(['tucson']))

    const markup = renderVehicleDetailPage('tucson-2026')

    expect(markup).toContain('Variants')
    expect(markup).toContain('TUCSON family')
    expect(markup).toContain('TUCSON')
    expect(markup).toContain('TUCSON Hybrid')
    expect(markup).toContain('TUCSON Plug-in Hybrid')
  })

  it('omits the variants section for vehicles with no sibling variants', () => {
    const venueVariants = vehicles.filter((vehicle) => vehicle.baseModelId === 'venue')

    expect(venueVariants).toHaveLength(1)

    const markup = renderVehicleDetailPage('venue-2026')

    expect(markup).not.toContain('Variants')
    expect(markup).not.toContain('VENUE family')
  })

  it('renders the enriched hybrid detail sections from the live catalog', () => {
    const markup = renderVehicleDetailPage('tucson-hybrid-2026')

    expect(markup).toContain('Recognition')
    expect(markup).toContain('Quick answers')
    expect(markup).toContain('Driver assistance and protection')
    expect(markup).toContain('Why choose hybrid')
    expect(markup).toContain('Trim walkthrough')
    expect(markup).toContain('Forward Collision-Avoidance Assist with Pedestrian, Cyclist, and Junction Turning Detection (FCA-JT)')
    expect(markup).toContain('hybrid-advantage-tile__icon')
    expect(markup).toContain('Miles more fun with hybrid MPG and best-in-class safety features.')
    expect(markup).toContain('Previous trim cards')
  })

  it('shows the full Tucson family trim count and keeps faq after awards', () => {
    const markup = renderVehicleDetailPage('tucson-phev-2026')

    expect(markup).toContain('12 TUCSON trims')
    expect(markup.indexOf('Trim walkthrough')).toBeGreaterThan(markup.indexOf('TUCSON family'))
    expect(markup.indexOf('Driver assistance and protection')).toBeGreaterThan(markup.indexOf('Trim walkthrough'))
    expect(markup.indexOf('Recognition')).toBeGreaterThan(markup.indexOf('Driver assistance and protection'))
    expect(markup.indexOf('Quick answers')).toBeGreaterThan(markup.indexOf('Recognition'))
  })

  it('renders electric-advantage content from the live catalog', () => {
    const markup = renderVehicleDetailPage('ioniq-5-2026')

    expect(markup).toContain('Why choose electric')
    expect(markup).toContain('No more stopping at the gas pump')
    expect(markup).toContain('Trim walkthrough')
    expect(markup).toContain('Tesla Supercharger compatible')
  })

  it('renders supplemental hybrid detail content for Sonata Hybrid', () => {
    const markup = renderVehicleDetailPage('sonata-hybrid-2026')

    expect(markup).toContain('Why choose hybrid')
    expect(markup).toContain('Better MPG')
    expect(markup).toContain('Blind-Spot View Monitor (BVM)')
  })

  it('renders supplemental electric detail content for IONIQ 9', () => {
    const markup = renderVehicleDetailPage('ioniq-9-2026')

    expect(markup).toContain('Why choose electric')
    expect(markup).toContain('Zero tailpipe emissions')
    expect(markup).toContain('Trim walkthrough')
  })

  it('renders concept-specific fallback content for Future Concepts', () => {
    const markup = renderVehicleDetailPage('vision-concepts-2026')

    expect(markup).toContain('Quick answers')
    expect(markup).toContain('Concept stream')
    expect(markup).toContain('What does Future Concepts represent in this prototype?')
  })

  it('keeps vehicle detail hero media image-based for Palisade', () => {
    const markup = renderVehicleDetailPage('palisade-2026')

    expect(markup).toContain('vehicle-hero-media--image')
    expect(markup).not.toContain('vehicle-hero-media--video')
    expect(markup).not.toContain('<video')
  })
})