import { memo } from 'react'
import type { Vehicle } from '../data/hyundaiData'
import { HeroVideo } from './HeroVideo'

type VehicleHeroMediaProps = {
  vehicle: Vehicle
}

function VehicleHeroMediaComponent({ vehicle }: VehicleHeroMediaProps) {
  if (vehicle.heroVideoUrl && (vehicle.heroPosterUrl ?? vehicle.sourceImageUrl)) {
    return (
      <div className="vehicle-hero-media vehicle-hero-media--video">
        <HeroVideo videoUrl={vehicle.heroVideoUrl} posterUrl={vehicle.heroPosterUrl ?? vehicle.sourceImageUrl!} />
      </div>
    )
  }

  return (
    <div className="vehicle-hero-media vehicle-hero-media--image">
      {vehicle.sourceImageUrl ? (
        <img
          className="vehicle-hero-image"
          src={vehicle.sourceImageUrl}
          alt={`${vehicle.year} ${vehicle.model}`}
          decoding="async"
        />
      ) : (
        <div className="vehicle-silhouette vehicle-silhouette--hero" />
      )}
    </div>
  )
}

export const VehicleHeroMedia = memo(VehicleHeroMediaComponent)