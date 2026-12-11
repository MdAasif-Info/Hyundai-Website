import { Info, Plus, Tag } from 'lucide-react'
import { memo } from 'react'
import { Link } from 'react-router-dom'
import type { Vehicle } from '../data/hyundaiData'
import { describeOffer, headlineOffer, offerBadgeLabel } from '../../shared/offers'

type VehicleCardProps = Readonly<{
  vehicle: Vehicle
  highlighted: boolean
  comparisonSelected: boolean
  onToggleComparison: (vehicleId: string) => void
}>

function VehicleCardComponent({
  vehicle,
  highlighted,
  comparisonSelected,
  onToggleComparison,
}: VehicleCardProps) {
  const bestOffer = headlineOffer(vehicle.offers)

  return (
    <article
      className={[
        'vehicle-card vehicle-strip-card',
        highlighted ? 'highlighted' : '',
        comparisonSelected ? 'comparison-selected' : '',
      ].filter(Boolean).join(' ')}
    >
      <div className="vehicle-copy">
        <div className="vehicle-card-topline">
          <p className="vehicle-year">{vehicle.year}</p>
          <button
            type="button"
            className={`compare-toggle ${comparisonSelected ? 'selected' : ''}`}
            aria-pressed={comparisonSelected}
            onClick={() => onToggleComparison(vehicle.id)}
            aria-label={comparisonSelected ? `Remove ${vehicle.model} from compare` : `Compare ${vehicle.model}`}
          >
            <span className="compare-toggle__icon" aria-hidden="true">
              <Plus size={12} strokeWidth={2.3} />
            </span>
            <span>Compare</span>
          </button>
        </div>

        <h3 className="vehicle-model">
          <Link to={`/vehicles/${vehicle.id}`}>
            {vehicle.model}
          </Link>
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

        {bestOffer ? (
          <Link className="vehicle-offer-badge" to={`/vehicles/${vehicle.id}#offers`} aria-label={`Current offer: ${describeOffer(bestOffer)}`}>
            <Tag size={12} strokeWidth={2.2} aria-hidden="true" />
            <span>{offerBadgeLabel(bestOffer)}</span>
          </Link>
        ) : null}
      </div>

      <Link
        className="vehicle-visual vehicle-visual--strip vehicle-visual-link"
        to={`/vehicles/${vehicle.id}`}
        aria-label={`View ${vehicle.year} ${vehicle.model} details`}
      >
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
      </Link>

      <div className="vehicle-actions vehicle-actions--strip">
        <Link to={`/vehicles/${vehicle.id}`}>
          Build
        </Link>
        <Link to={`/vehicles/${vehicle.id}`}>
          Search Inventory
        </Link>
      </div>
    </article>
  )
}

export const VehicleCard = memo(VehicleCardComponent)