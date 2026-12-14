import { useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import type { Vehicle, VehicleSpecKey } from '../data/hyundaiData'
import { getVisibleVehicleSpecRows, hasMeaningfulVehicleSpecValue, type VehicleSpecRow } from '../lib/vehicleSpecs'

type ComparisonPanelProps = Readonly<{
  comparisonVehicles: Vehicle[]
  /** Spec rows the user asked about in chat ("compare their drivetrain"). */
  highlightedSpecs?: VehicleSpecKey[]
  onClose: () => void
}>

type VehicleSpecTableProps = Readonly<{
  vehicles: Vehicle[]
  highlightedSpecs?: VehicleSpecKey[]
  ariaLabel?: string
}>

/** Specs where a bigger number is the stronger figure, so the leader can be marked. */
const NUMERIC_SPEC_KEYS = new Set<VehicleSpecKey>([
  'horsepower',
  'torque',
  'electricMotorOutput',
  'towingCapacity',
  'seating',
  'cargoVolume',
  'interiorVolume',
])

const firstNumber = (value: string) => {
  const match = value.replace(/,/g, '').match(/\d+(?:\.\d+)?/)
  return match ? Number(match[0]) : null
}

/** Column index of the highest value for numeric rows, when there is a single clear leader. */
const findLeadingVehicleIndex = (row: VehicleSpecRow, vehicles: Vehicle[]) => {
  if (!NUMERIC_SPEC_KEYS.has(row.key) || vehicles.length < 2) return null
  const numbers = vehicles.map((vehicle) => firstNumber(row.getValue(vehicle)))
  if (numbers.filter((value) => value !== null).length < 2) return null
  const max = Math.max(...numbers.map((value) => value ?? -Infinity))
  const leaders = numbers.filter((value) => value === max)
  return leaders.length === 1 ? numbers.indexOf(max) : null
}

const normalizeValue = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ')

const valuesDiffer = (row: VehicleSpecRow, vehicles: Vehicle[]) =>
  new Set(vehicles.map((vehicle) => normalizeValue(row.getValue(vehicle)))).size > 1

const staggerStyle = (index: number) => ({ '--i': index }) as CSSProperties

export function VehicleSpecTable(props: Readonly<VehicleSpecTableProps>) {
  const { vehicles, highlightedSpecs = [], ariaLabel = 'Vehicle specification table' } = props
  const [hoveredColumn, setHoveredColumn] = useState<number | null>(null)
  const [differencesOnly, setDifferencesOnly] = useState(false)
  const highlightedSpecSet = new Set(highlightedSpecs)
  const isComparison = vehicles.length > 1
  const allRows = getVisibleVehicleSpecRows(vehicles)
  // Requested rows lead the table so they are the first thing the eye lands on.
  const orderedRows = [
    ...allRows.filter((row) => highlightedSpecSet.has(row.key)),
    ...allRows.filter((row) => !highlightedSpecSet.has(row.key)),
  ]
  const visibleRows = differencesOnly
    ? orderedRows.filter((row) => highlightedSpecSet.has(row.key) || valuesDiffer(row, vehicles))
    : orderedRows
  const hiddenRowCount = orderedRows.length - visibleRows.length

  const columnClass = (index: number) => (hoveredColumn === index ? ' is-column-hovered' : '')

  return (
    <div className={`comparison-table-wrap comparison-table-wrap--${vehicles.length}`}>
      {isComparison ? (
        <div className="comparison-toolbar-row">
          <button
            type="button"
            className={`comparison-diff-toggle ${differencesOnly ? 'is-on' : ''}`}
            aria-pressed={differencesOnly}
            onClick={() => setDifferencesOnly((current) => !current)}
          >
            <span className="comparison-diff-toggle__track" aria-hidden="true">
              <span className="comparison-diff-toggle__thumb" />
            </span>
            Show differences only
          </button>
          {differencesOnly && hiddenRowCount > 0 ? (
            <span className="comparison-toolbar-row__note" aria-live="polite">
              {hiddenRowCount} matching {hiddenRowCount === 1 ? 'row' : 'rows'} hidden
            </span>
          ) : null}
        </div>
      ) : null}

      <table className="comparison-table" aria-label={ariaLabel} onPointerLeave={() => setHoveredColumn(null)}>
        <colgroup>
          <col className="comparison-table__label-col" />
          {vehicles.map((vehicle) => (
            <col key={vehicle.id} />
          ))}
        </colgroup>
        <thead>
          <tr>
            <th scope="col" className="comparison-table__label-column">Model</th>
            {vehicles.map((vehicle, index) => (
              <th
                scope="col"
                key={vehicle.id}
                className={`comparison-table__vehicle-column${columnClass(index)}`}
                onPointerEnter={() => setHoveredColumn(index)}
              >
                <div className="comparison-hero-card" style={staggerStyle(index)}>
                  <div className="comparison-visual">
                    {vehicle.sourceImageUrl ? (
                      <img className="comparison-image" src={vehicle.sourceImageUrl} alt={`${vehicle.year} ${vehicle.model}`} />
                    ) : (
                      <div className="vehicle-silhouette" />
                    )}
                  </div>

                  <p className="comparison-year">{vehicle.year}</p>
                  <h4>{vehicle.model}</h4>
                  <p className="comparison-msrp">Starting MSRP ${vehicle.msrp.toLocaleString()}</p>

                  <div className="comparison-links">
                    <a href={vehicle.href} target="_blank" rel="noreferrer">
                      Build
                    </a>
                    <Link to={`/vehicles/${vehicle.id}`}>
                      Explore
                    </Link>
                  </div>
                </div>
              </th>
            ))}
          </tr>
        </thead>

        <tbody>
          {visibleRows.map((row, rowIndex) => {
            const isHighlighted = highlightedSpecSet.has(row.key)
            const leaderIndex = findLeadingVehicleIndex(row, vehicles)
            return (
              <tr
                key={row.key}
                className={isHighlighted ? 'comparison-table__row comparison-table__row--highlighted' : 'comparison-table__row'}
                data-spec-key={row.key}
                style={staggerStyle(rowIndex)}
              >
                <th scope="row">
                  <span className="comparison-table__row-label">{row.label}</span>
                  {isHighlighted ? <span className="comparison-table__requested">Requested</span> : null}
                </th>
                {vehicles.map((vehicle, index) => {
                  const value = row.getValue(vehicle)
                  const isLeader = leaderIndex === index
                  return (
                    <td
                      key={`${vehicle.id}-${row.key}`}
                      className={`${isLeader ? 'is-leader' : ''}${hasMeaningfulVehicleSpecValue(value) ? '' : ' is-empty'}${columnClass(index)}`}
                      onPointerEnter={() => setHoveredColumn(index)}
                    >
                      <span>{value}</span>
                      {isLeader ? <span className="comparison-table__leader">Highest</span> : null}
                    </td>
                  )
                })}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

export function ComparisonPanel(props: Readonly<ComparisonPanelProps>) {
  const { comparisonVehicles, highlightedSpecs = [], onClose } = props
  const focusRows = getVisibleVehicleSpecRows(comparisonVehicles, highlightedSpecs)

  return (
    <div className="comparison-shell">
      <div className="comparison-header">
        <div>
          <p className="eyebrow">Comparison</p>
          <h3>Comparing Hyundai Models</h3>
          <p className="comparison-subtitle">Review the core specs and convenience features for your current shortlist.</p>
        </div>

        <button type="button" onClick={onClose}>
          Close
        </button>
      </div>
      {focusRows.length > 0 ? (
        <p className="comparison-focus" role="status">
          <span className="comparison-focus__label">Highlighting what you asked about</span>
          <span className="comparison-focus__items">
            {focusRows.map((row) => (
              <span className="comparison-focus__item" key={row.key}>
                {row.label}
              </span>
            ))}
          </span>
        </p>
      ) : null}
      <VehicleSpecTable
        vehicles={comparisonVehicles}
        highlightedSpecs={focusRows.map((row) => row.key)}
        ariaLabel="Comparison specification table"
      />
    </div>
  )
}
