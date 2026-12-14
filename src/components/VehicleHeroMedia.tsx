import { memo } from 'react'
import type { Vehicle } from '../data/hyundaiData'
import { getVehicleHeroMediaKind } from '../lib/vehicleHeroMedia'
import { HeroVideo } from './HeroVideo'

type VehicleHeroMediaProps = {
  vehicle: Vehicle
}

function VehicleHeroMediaComponent({ vehicle }: VehicleHeroMediaProps) {
  const kind = getVehicleHeroMediaKind(vehicle)
  const alt = `${vehicle.year} ${vehicle.model}`

  if (kind === 'video' && vehicle.heroVideoUrl) {
    return (
      <div className="vehicle-hero-media vehicle-hero-media--video">
        <HeroVideo
          key={vehicle.heroVideoUrl}
          videoUrl={vehicle.heroVideoUrl}
          posterUrl={vehicle.heroPosterUrl ?? vehicle.heroImageUrl ?? vehicle.sourceImageUrl}
          showToggle
        />
      </div>
    )
  }

  if (kind === 'photo' && vehicle.heroImageUrl) {
    return (
      <div className="vehicle-hero-media vehicle-hero-media--photo">
        <img className="vehicle-hero-photo" src={vehicle.heroImageUrl} alt={alt} decoding="async" />
      </div>
    )
  }

  return (
    <div className="vehicle-hero-media vehicle-hero-media--image">
      {vehicle.sourceImageUrl ? (
        <img className="vehicle-hero-image" src={vehicle.sourceImageUrl} alt={alt} decoding="async" />
      ) : (
        <div className="vehicle-silhouette vehicle-silhouette--hero" />
      )}
    </div>
  )
}

export const VehicleHeroMedia = memo(VehicleHeroMediaComponent)
