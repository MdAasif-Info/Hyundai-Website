import { Link, useParams } from 'react-router-dom'
import { VehicleHeroMedia } from '../components/VehicleHeroMedia'
import type { Vehicle } from '../data/hyundaiData'

type VehicleDetailPageProps = {
  vehicles: Vehicle[]
}

type DetailItem = {
  label: string
  value: string
}

const formatCurrency = (value: number) => `$${value.toLocaleString()}`

const formatBaseModelLabel = (baseModelId: string) =>
  baseModelId
    .split('-')
    .map((segment) => (Number.isNaN(Number(segment)) ? segment.toUpperCase() : segment))
    .join(' ')

const buildHeroStats = (vehicle: Vehicle): DetailItem[] => {
  const stats: DetailItem[] = []

  if (vehicle.mpg) {
    stats.push({ label: 'MPG', value: vehicle.mpg })
  }
  if (vehicle.horsepower) {
    stats.push({ label: 'Horsepower', value: `${vehicle.horsepower} hp` })
  }
  if (vehicle.drivetrain) {
    stats.push({ label: 'Drivetrain', value: vehicle.drivetrain })
  }
  if (stats.length < 3 && vehicle.shownPrice > 0) {
    stats.push({ label: 'As shown', value: formatCurrency(vehicle.shownPrice) })
  }
  if (stats.length < 3) {
    stats.push({ label: 'Powertrain', value: vehicle.powertrain })
  }
  if (stats.length < 3) {
    stats.push({ label: 'Category', value: vehicle.category })
  }

  return stats.slice(0, 3)
}

const buildKeySpecs = (vehicle: Vehicle): DetailItem[] => {
  const specs: Array<DetailItem | null> = [
    { label: 'Powertrain', value: vehicle.powertrain },
    vehicle.mpg ? { label: 'MPG', value: vehicle.mpg } : null,
    vehicle.seating ? { label: 'Seating', value: `${vehicle.seating}` } : null,
    vehicle.cargoVolume ? { label: 'Cargo volume', value: vehicle.cargoVolume } : null,
    vehicle.drivetrain ? { label: 'Drivetrain', value: vehicle.drivetrain } : null,
  ]

  return specs.filter((spec): spec is DetailItem => Boolean(spec))
}

export function VehicleDetailPage({ vehicles }: VehicleDetailPageProps) {
  const { id } = useParams<{ id: string }>()
  const vehicle = vehicles.find((entry) => entry.id === id) ?? null

  if (!vehicle) {
    return (
      <section className="vehicle-detail-page vehicle-detail-page--missing">
        <p className="eyebrow">Vehicle Detail</p>
        <h1>Vehicle not found</h1>
        <p>We could not find that model in the current prototype catalog.</p>
        <Link className="detail-back-link" to="/">
          Back to lineup
        </Link>
      </section>
    )
  }

  const heroStats = buildHeroStats(vehicle)
  const keySpecs = buildKeySpecs(vehicle)
  const baseModel = vehicle.baseModelId
  const variants = vehicles
    .filter((entry) => entry.baseModelId === baseModel)
    .sort((left, right) => left.msrp - right.msrp)

  return (
    <section className="vehicle-detail-page">
      <div className="vehicle-detail-hero">
        <VehicleHeroMedia vehicle={vehicle} />

        <div className="vehicle-detail-hero__copy">
          <Link className="detail-back-link" to="/">
            Back to lineup
          </Link>
          <p className="eyebrow">Vehicle detail</p>
          <h1>{vehicle.year} {vehicle.model}</h1>
          {vehicle.tagline ? <p className="vehicle-detail-tagline">{vehicle.tagline}</p> : null}
          <p className="vehicle-detail-summary">{vehicle.blurb}</p>

          <div className="vehicle-detail-msrp">
            <span>Starting MSRP</span>
            <strong>{formatCurrency(vehicle.msrp)}</strong>
          </div>

          {heroStats.length > 0 ? (
            <div className="vehicle-detail-stat-grid" aria-label="Headline vehicle stats">
              {heroStats.map((stat) => (
                <div className="vehicle-detail-stat" key={`${stat.label}-${stat.value}`}>
                  <span>{stat.label}</span>
                  <strong>{stat.value}</strong>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </div>

      {keySpecs.length > 0 ? (
        <section className="vehicle-detail-section">
          <div className="section-heading section-heading--detail">
            <div>
              <p className="eyebrow">Key specs</p>
              <h2>What we already know</h2>
            </div>
          </div>
          <div className="vehicle-spec-grid">
            {keySpecs.map((spec) => (
              <div className="vehicle-spec-card" key={`${spec.label}-${spec.value}`}>
                <span>{spec.label}</span>
                <strong>{spec.value}</strong>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {variants.length > 1 ? (
        <section className="vehicle-detail-section">
          <div className="section-heading section-heading--detail">
            <div>
              <p className="eyebrow">Variants</p>
              <h2>{formatBaseModelLabel(baseModel)} family</h2>
            </div>
          </div>
          <div className="variant-row" aria-label="Related variants">
            {variants.map((variant) => (
              <Link className={`variant-card ${variant.id === vehicle.id ? 'active' : ''}`} key={variant.id} to={`/vehicles/${variant.id}`}>
                <span>{variant.year}</span>
                <strong>{variant.model}</strong>
                <small>{formatCurrency(variant.msrp)}</small>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {vehicle.awards && vehicle.awards.length > 0 ? (
        <section className="vehicle-detail-section">
          <div className="section-heading section-heading--detail">
            <div>
              <p className="eyebrow">Awards</p>
              <h2>Recognition</h2>
            </div>
          </div>
          <div className="detail-list-grid">
            {vehicle.awards.map((award) => (
              <article className="detail-list-card" key={award.title}>
                <strong>{award.title}</strong>
                <p>{award.description}</p>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {vehicle.faqs && vehicle.faqs.length > 0 ? (
        <section className="vehicle-detail-section">
          <div className="section-heading section-heading--detail">
            <div>
              <p className="eyebrow">FAQ</p>
              <h2>Quick answers</h2>
            </div>
          </div>
          <div className="detail-list-grid">
            {vehicle.faqs.map((faq) => (
              <article className="detail-list-card" key={faq.question}>
                <strong>{faq.question}</strong>
                <p>{faq.answer}</p>
              </article>
            ))}
          </div>
        </section>
      ) : null}
    </section>
  )
}