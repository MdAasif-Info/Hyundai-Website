import type { RefObject } from 'react'
import { ConceptVehicleCard } from './ConceptVehicleCard'
import { HeroVideo } from './HeroVideo'
import { VehicleCard } from './VehicleCard'
import type { Vehicle } from '../data/hyundaiData'

type BrowseExperienceProps = {
  showVehicleView: boolean
  isFutureVehiclesView: boolean
  vehicleViewTitle: string
  visibleVehicles: Vehicle[]
  comparisonVehicles: Vehicle[]
  highlightedVehicleId: string | null
  openModal: string | null
  vehicleSectionRef: RefObject<HTMLElement | null>
  comparisonSectionRef: RefObject<HTMLElement | null>
  onCloseComparison: () => void
  homeHeroVideoUrl: string
  homeHeroPosterUrl: string
}

export function BrowseExperience({
  showVehicleView,
  isFutureVehiclesView,
  vehicleViewTitle,
  visibleVehicles,
  comparisonVehicles,
  highlightedVehicleId,
  openModal,
  vehicleSectionRef,
  comparisonSectionRef,
  onCloseComparison,
  homeHeroVideoUrl,
  homeHeroPosterUrl,
}: BrowseExperienceProps) {
  return (
    <>
      {!showVehicleView ? (
        <section className="hero-home hero-home--expanded">
          <HeroVideo videoUrl={homeHeroVideoUrl} posterUrl={homeHeroPosterUrl} />
          <div className="hero-overlay" />

          <div className="hero-content">
            <p className="eyebrow">Official Hyundai lineup</p>
            <h1>Cars, SUVs and EVs made simple.</h1>
            <p className="hero-copy">
              Browse the lineup, then ask HeyHyundai to narrow the page by body style, budget,
              powertrain or comparison intent.
            </p>
          </div>
        </section>
      ) : (
        <>
          <div className="section-heading section-heading--vehicle-view">
            <div>
              <p className="eyebrow">Vehicle lineup</p>
              <h2>{vehicleViewTitle}</h2>
            </div>
          </div>

          <section className="vehicle-section" ref={vehicleSectionRef}>
            <section
              className={`vehicle-grid ${isFutureVehiclesView ? 'vehicle-grid--concepts' : ''}`}
              aria-label="Visible vehicles"
            >
              {visibleVehicles.map((vehicle) => (
                isFutureVehiclesView ? (
                  <ConceptVehicleCard key={vehicle.id} vehicle={vehicle} />
                ) : (
                  <VehicleCard
                    key={vehicle.id}
                    vehicle={vehicle}
                    highlighted={highlightedVehicleId === vehicle.id}
                  />
                )
              ))}
            </section>
          </section>
        </>
      )}

      {openModal === 'comparison' && comparisonVehicles.length > 0 ? (
        <section className="comparison-panel" aria-label="Comparison view" ref={comparisonSectionRef}>
          <div className="comparison-header">
            <div>
              <p className="eyebrow">Comparison View</p>
              <h3>{comparisonVehicles.map((vehicle) => vehicle.model).join(' vs ')}</h3>
            </div>
            <button type="button" onClick={onCloseComparison}>
              Close
            </button>
          </div>
          <div className="comparison-grid">
            {comparisonVehicles.map((vehicle) => (
              <div className="comparison-column" key={vehicle.id}>
                <div className="comparison-visual" style={{ background: vehicle.color }}>
                  {vehicle.sourceImageUrl ? (
                    <img className="comparison-image" src={vehicle.sourceImageUrl} alt={`${vehicle.year} ${vehicle.model}`} />
                  ) : (
                    <div className="vehicle-silhouette" />
                  )}
                </div>
                <strong>{vehicle.model}</strong>
                <span>{vehicle.powertrain}</span>
                <span>${vehicle.msrp.toLocaleString()} MSRP</span>
                <span>{vehicle.blurb}</span>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </>
  )
}