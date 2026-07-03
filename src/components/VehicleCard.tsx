import { Info } from 'lucide-react'
import { memo } from 'react'
import type { Vehicle } from '../data/hyundaiData'

type VehicleCardProps = {
  vehicle: Vehicle
  highlighted: boolean
}

function VehicleCardComponent({ vehicle, highlighted }: VehicleCardProps) {
  return (
    <article className={`vehicle-card vehicle-strip-card ${highlighted ? 'highlighted' : ''}`}>
      <div className="vehicle-copy">
        <p className="vehicle-year">{vehicle.year}</p>

        <h3 className="vehicle-model">
          <a href={vehicle.href} target="_blank" rel="noreferrer">
            {vehicle.model}
          </a>
        </h3>

        <p className="vehicle-msrp">
          <strong>${vehicle.msrp.toLocaleString()}</strong>
          <span>Starting MSRP</span>
          <span className="vehicle-info-icon" aria-hidden="true">
            <Info size={12} strokeWidth={2.2} />
          </span>
        </p>

        {vehicle.shownPrice > 0 ? (
          <p className="vehicle-shown-price">${vehicle.shownPrice.toLocaleString()} as shown</p>
        ) : null}
      </div>

      <div className="vehicle-visual vehicle-visual--strip">
        {vehicle.sourceImageUrl ? (
          <img
            className="vehicle-image vehicle-image--strip"
            src={vehicle.sourceImageUrl}
            alt={`${vehicle.year} ${vehicle.model}`}
            loading="lazy"
            decoding="async"
          />
        ) : (
          <div className="vehicle-silhouette vehicle-silhouette--strip" />
        )}
        <div className="vehicle-reflection" aria-hidden="true" />
      </div>

      <div className="vehicle-actions vehicle-actions--strip">
        <a href={vehicle.href} target="_blank" rel="noreferrer">
          Build
        </a>
        <a href={vehicle.href} target="_blank" rel="noreferrer">
          Search Inventory
        </a>
      </div>
    </article>
  )
}

export const VehicleCard = memo(VehicleCardComponent)