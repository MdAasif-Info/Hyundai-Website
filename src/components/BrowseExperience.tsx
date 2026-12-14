import type { RefObject } from 'react'
import { ComparisonPanel, VehicleSpecTable } from './ComparisonPanel'
import { ConceptVehicleCard } from './ConceptVehicleCard'
import { HeroCarousel } from './HeroCarousel'
import { HeroVideo } from './HeroVideo'
import { VehicleCard } from './VehicleCard'
import type { Vehicle, VehicleSpecKey } from '../data/hyundaiData'
import type { HeroSlide } from '../../shared/hero'

type BrowseExperienceProps = Readonly<{
  showVehicleView: boolean
  isFutureVehiclesView: boolean
  vehicleViewTitle: string
  visibleVehicles: Vehicle[]
  selectedComparisonVehicleIds: string[]
  comparisonVehicles: Vehicle[]
  /** Spec rows to highlight in the comparison view (from a chat comparison prompt). */
  comparisonHighlightedSpecs: VehicleSpecKey[]
  comparisonMessage: string | null
  highlightedVehicleId: string | null
  specTableVehicles: Vehicle[]
  highlightedSpecs: VehicleSpecKey[]
  openModal: string | null
  vehicleSectionRef: RefObject<HTMLElement | null>
  comparisonSectionRef: RefObject<HTMLElement | null>
  canOpenComparison: boolean
  onOpenComparison: () => void
  onToggleComparison: (vehicleId: string) => void
  onCloseComparison: () => void
  homeHeroVideoUrl: string
  homeHeroPosterUrl: string
  /** Scraped hero slides; when empty the built-in hero video is shown. */
  heroSlides: HeroSlide[]
}>

export function BrowseExperience(props: Readonly<BrowseExperienceProps>) {
  const {
    showVehicleView,
    isFutureVehiclesView,
    vehicleViewTitle,
    visibleVehicles,
    selectedComparisonVehicleIds,
    comparisonVehicles,
    comparisonHighlightedSpecs,
    comparisonMessage,
    highlightedVehicleId,
    specTableVehicles,
    highlightedSpecs,
    openModal,
    vehicleSectionRef,
    comparisonSectionRef,
    canOpenComparison,
    onOpenComparison,
    onToggleComparison,
    onCloseComparison,
    homeHeroVideoUrl,
    homeHeroPosterUrl,
    heroSlides,
  } = props

  return (
    <>
      {!showVehicleView && heroSlides.length > 0 ? (
        <HeroCarousel slides={heroSlides} />
      ) : !showVehicleView ? (
        <section className="hero-home hero-home--expanded">
          <HeroVideo videoUrl={homeHeroVideoUrl} posterUrl={homeHeroPosterUrl} />
          <div className="hero-text-scrim" aria-hidden="true" />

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
            {specTableVehicles.length > 0 ? (
              <section className="spec-answer-section" aria-label="Vehicle specs">
                <div className="spec-answer-section__header">
                  <p className="eyebrow">Vehicle specs</p>
                  <h3>Review the requested specs side by side.</h3>
                </div>
                <VehicleSpecTable
                  vehicles={specTableVehicles}
                  highlightedSpecs={highlightedSpecs}
                  ariaLabel="Vehicle specs table"
                />
              </section>
            ) : !isFutureVehiclesView ? (
              <div className="compare-toolbar" aria-label="Compare vehicles">
                <div className="compare-toolbar__copy">
                  <p className="eyebrow">Compare</p>
                  <h3>Compare up to 3 Hyundai models</h3>
                  <p>Select 2 or 3 vehicles to open a side-by-side spec table.</p>
                  {comparisonMessage ? (
                    <output className="compare-toolbar__message">{comparisonMessage}</output>
                  ) : null}
                </div>

                <div className="compare-toolbar__actions">
                  <span className="compare-toolbar__count">{selectedComparisonVehicleIds.length} selected</span>
                  <button type="button" onClick={onOpenComparison} disabled={!canOpenComparison}>
                    Compare selected
                  </button>
                </div>
              </div>
            ) : null}

            {specTableVehicles.length === 0 ? (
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
                      comparisonSelected={selectedComparisonVehicleIds.includes(vehicle.id)}
                      onToggleComparison={onToggleComparison}
                    />
                  )
                ))}
              </section>
            ) : null}
          </section>
        </>
      )}

      {openModal === 'comparison' && comparisonVehicles.length >= 2 ? (
        <section className="comparison-panel" aria-label="Comparison view" ref={comparisonSectionRef}>
          <ComparisonPanel
            comparisonVehicles={comparisonVehicles}
            highlightedSpecs={comparisonHighlightedSpecs}
            onClose={onCloseComparison}
          />
        </section>
      ) : null}
    </>
  )
}