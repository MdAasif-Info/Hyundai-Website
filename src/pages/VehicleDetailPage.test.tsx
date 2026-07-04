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
})