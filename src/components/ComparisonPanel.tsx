import { Link } from 'react-router-dom'
import type { Vehicle, VehicleSpecKey } from '../data/hyundaiData'
import { getVisibleVehicleSpecRows } from '../lib/vehicleSpecs'

type ComparisonPanelProps = Readonly<{
  comparisonVehicles: Vehicle[]
  onClose: () => void
}>

type VehicleSpecTableProps = Readonly<{
  vehicles: Vehicle[]
  highlightedSpecs?: VehicleSpecKey[]
  ariaLabel?: string
}>

export function VehicleSpecTable(props: Readonly<VehicleSpecTableProps>) {
  const { vehicles, highlightedSpecs = [], ariaLabel = 'Vehicle specification table' } = props
  const highlightedSpecSet = new Set(highlightedSpecs)
  const visibleRows = getVisibleVehicleSpecRows(vehicles)

  return (
    <div className="comparison-table-wrap">
      <table className="comparison-table" aria-label={ariaLabel}>
        <thead>
          <tr>
            <th scope="col" className="comparison-table__label-column">Model</th>
            {vehicles.map((vehicle) => (
              <th scope="col" key={vehicle.id}>
                <div className="comparison-hero-card">
                  <div className="comparison-visual" style={{ background: vehicle.color }}>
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
          {visibleRows.map((row) => (
            <tr
              key={row.key}
              className={highlightedSpecSet.has(row.key) ? 'comparison-table__row comparison-table__row--highlighted' : 'comparison-table__row'}
              data-spec-key={row.key}
            >
              <th scope="row">{row.label}</th>
              {vehicles.map((vehicle) => (
                <td key={`${vehicle.id}-${row.key}`}>{row.getValue(vehicle)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function ComparisonPanel(props: Readonly<ComparisonPanelProps>) {
  const { comparisonVehicles, onClose } = props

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
      <VehicleSpecTable vehicles={comparisonVehicles} ariaLabel="Comparison specification table" />
    </div>
  )
}