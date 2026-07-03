import { memo } from 'react'
import type { Vehicle } from '../data/hyundaiData'

type ConceptVehicleCardProps = {
  vehicle: Vehicle
}

function ConceptVehicleCardComponent({ vehicle }: ConceptVehicleCardProps) {
  return (
    <article className="concept-vehicle-card">
      <a className="concept-vehicle-link" href={vehicle.href} target="_blank" rel="noreferrer">
        <div className="concept-vehicle-media" style={{ background: vehicle.color }}>
          {vehicle.sourceImageUrl ? (
            <img
              className="concept-vehicle-image"
              src={vehicle.sourceImageUrl}
              alt={`${vehicle.year} ${vehicle.model}`}
              loading="lazy"
              decoding="async"
            />
          ) : null}
          <div className="concept-vehicle-overlay">
            <p className="concept-vehicle-eyebrow">Future vehicle</p>
            <h3>{vehicle.model}</h3>
            <span>Learn more</span>
          </div>
        </div>
      </a>
    </article>
  )
}

export const ConceptVehicleCard = memo(ConceptVehicleCardComponent)