// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { vehicles } from '../data/hyundaiData'
import { ComparisonPanel, VehicleSpecTable } from './ComparisonPanel'

const findVehicle = (vehicleId: string) => {
  const vehicle = vehicles.find((entry) => entry.id === vehicleId)
  if (!vehicle) {
    throw new Error(`Missing vehicle fixture: ${vehicleId}`)
  }

  return vehicle
}

describe('VehicleSpecTable', () => {
  afterEach(() => {
    cleanup()
  })

  it('highlights multiple requested spec rows for a single-vehicle spec answer', () => {
    render(
      <MemoryRouter>
        <VehicleSpecTable
          vehicles={[findVehicle('tucson-hybrid-2026')]}
          highlightedSpecs={['horsepower', 'wirelessCharging']}
          ariaLabel="Vehicle specs table"
        />
      </MemoryRouter>,
    )

    const horsepowerRow = screen.getByText('Horsepower').closest('tr')
    const wirelessChargingRow = screen.getByText('Wireless device charging').closest('tr')
    const cargoRow = screen.getByText('Cargo volume').closest('tr')

    expect(horsepowerRow?.className).toContain('comparison-table__row--highlighted')
    expect(wirelessChargingRow?.className).toContain('comparison-table__row--highlighted')
    expect(cargoRow?.className).not.toContain('comparison-table__row--highlighted')
  })

  it('renders up to three vehicle columns for a spec comparison answer', () => {
    render(
      <MemoryRouter>
        <VehicleSpecTable
          vehicles={[
            findVehicle('tucson-hybrid-2026'),
            findVehicle('santa-fe-hybrid-2026'),
            findVehicle('palisade-2026'),
          ]}
          highlightedSpecs={['horsepower']}
          ariaLabel="Vehicle specs table"
        />
      </MemoryRouter>,
    )

    const table = screen.getByRole('table', { name: 'Vehicle specs table' })
    const tableQueries = within(table)

    expect(tableQueries.getAllByRole('columnheader', { name: 'Model' }).length).toBeGreaterThan(0)
    expect(tableQueries.getByRole('columnheader', { name: /TUCSON Hybrid/i })).toBeTruthy()
    expect(tableQueries.getByRole('columnheader', { name: /SANTA FE Hybrid/i })).toBeTruthy()
    expect(tableQueries.getByRole('columnheader', { name: /PALISADE/i })).toBeTruthy()
    expect(tableQueries.getAllByRole('columnheader')).toHaveLength(4)
  })

  it('omits unpublished spec rows instead of rendering placeholder dashes for a single vehicle', () => {
    render(
      <MemoryRouter>
        <VehicleSpecTable
          vehicles={[findVehicle('ioniq-5-n-2025')]}
          highlightedSpecs={['horsepower', 'torque', 'electricMotorOutput', 'towingCapacity']}
          ariaLabel="Vehicle specs table"
        />
      </MemoryRouter>,
    )

    expect(screen.getByText('Horsepower')).toBeTruthy()
    expect(screen.getByText('Torque')).toBeTruthy()
    expect(screen.getByText('Electric motor output')).toBeTruthy()
    expect(screen.queryByText('Towing capacity')).toBeNull()
  })

  it('lists requested rows first, names them in a banner and marks the highest value', () => {
    render(
      <MemoryRouter>
        <ComparisonPanel
          comparisonVehicles={[findVehicle('ioniq-9-2026'), findVehicle('ioniq-5-n-2025')]}
          highlightedSpecs={['drivetrain', 'horsepower']}
          onClose={() => undefined}
        />
      </MemoryRouter>,
    )

    const banner = screen.getByRole('status')
    expect(banner.textContent).toContain('Horsepower')
    expect(banner.textContent).toContain('Drivetrain')

    const bodyRows = screen.getAllByRole('row').slice(1)
    expect(bodyRows.slice(0, 2).map((row) => row.getAttribute('data-spec-key'))).toEqual(['horsepower', 'drivetrain'])
    expect(bodyRows[0].className).toContain('comparison-table__row--highlighted')

    const horsepowerCells = within(bodyRows[0]).getAllByRole('cell')
    expect(horsepowerCells[1].textContent).toContain('Highest')
    expect(horsepowerCells[0].textContent).not.toContain('Highest')
  })

  it('hides rows with identical values when "Show differences only" is on', () => {
    render(
      <MemoryRouter>
        <VehicleSpecTable vehicles={[findVehicle('tucson-hybrid-2026'), findVehicle('santa-fe-hybrid-2026')]} />
      </MemoryRouter>,
    )

    const rowCount = () => screen.getAllByRole('row').length
    const before = rowCount()
    fireEvent.click(screen.getByRole('button', { name: 'Show differences only' }))

    expect(rowCount()).toBeLessThan(before)
    for (const row of screen.getAllByRole('row').slice(1)) {
      const values = within(row).getAllByRole('cell').map((cell) => cell.textContent?.replace('Highest', '').trim())
      expect(new Set(values).size).toBeGreaterThan(1)
    }
  })
})