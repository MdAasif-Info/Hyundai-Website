import type { Vehicle } from '../data/hyundaiData'

export type VehicleHeroMediaKind = 'video' | 'photo' | 'image'

/** Best available hero: the model page video, then its lifestyle photo, then the cut-out image. */
export const getVehicleHeroMediaKind = (vehicle: Vehicle): VehicleHeroMediaKind => {
  if (vehicle.heroVideoUrl) return 'video'
  if (vehicle.heroImageUrl) return 'photo'
  return 'image'
}
