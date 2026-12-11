import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { VehicleHeroMedia } from '../components/VehicleHeroMedia'
import type { Vehicle } from '../data/hyundaiData'
import { describeOffer, formatOfferDate, offerTypeLabels, sortOffers } from '../../shared/offers'

type VehicleDetailPageProps = {
  vehicles: Vehicle[]
}

type DetailItem = {
  label: string
  value: string
}

type IconName = 'efficiency' | 'powertrain' | 'seating' | 'cargo' | 'drivetrain' | 'technology' | 'default'

type FamilyTrim = {
  key: string
  name: string
  msrp: number
  keySpecs: string[]
  vehicleId: string
  vehicleModel: string
  vehicleColor: string
  powertrain: string
  blurb: string
}

const formatCurrency = (value: number) => `$${value.toLocaleString()}`

const formatAvailabilityLabel = (availability: NonNullable<Vehicle['safetyFeatures']>[number]['availability']) => {
  switch (availability) {
    case 'standard_all_trims':
      return 'Standard on all trims'
    case 'standard_select_trims':
      return 'Standard on select trims'
    case 'optional':
      return 'Optional'
  }
}

const formatBaseModelLabel = (baseModelId: string) =>
  baseModelId
    .split('-')
    .map((segment) => (Number.isNaN(Number(segment)) ? segment.toUpperCase() : segment))
    .join(' ')

const normalizeLookupKey = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

const safetyMediaLibrary: Array<{ match: RegExp; src: string; alt: string }> = [
  { match: /forward collision|fca/, src: 'https://s7d1.scene7.com/is/image/hyundai/FCA:16-9?wid=640&hei=360&qlt=85,0&fmt=webp', alt: 'Hyundai Forward Collision-Avoidance Assist illustration' },
  { match: /smart cruise control|scc/, src: 'https://s7d1.scene7.com/is/image/hyundai/SCC:16-9?wid=640&hei=360&qlt=85,0&fmt=webp', alt: 'Hyundai Smart Cruise Control illustration' },
  { match: /highway driving assist|hda/, src: 'https://s7d1.scene7.com/is/image/hyundai/HDA:16-9?wid=640&hei=360&qlt=85,0&fmt=webp', alt: 'Hyundai Highway Driving Assist illustration' },
  { match: /driver attention|daw/, src: 'https://s7d1.scene7.com/is/image/hyundai/DAW:16-9?wid=640&hei=360&qlt=85,0&fmt=webp', alt: 'Hyundai Driver Attention Warning illustration' },
  { match: /lane keeping|lane following|lka|lfa/, src: 'https://s7d1.scene7.com/is/image/hyundai/LKA:16-9?wid=640&hei=360&qlt=85,0&fmt=webp', alt: 'Hyundai lane-keeping assistance illustration' },
  { match: /blind spot view monitor|blind spot collision|bvm|bcw/, src: 'https://s7d1.scene7.com/is/image/hyundai/BCW:16-9?wid=640&hei=360&qlt=85,0&fmt=webp', alt: 'Hyundai blind-spot safety illustration' },
  { match: /surround view monitor|svm/, src: 'https://s7d1.scene7.com/is/image/hyundai/SVM:16-9?wid=640&hei=360&qlt=85,0&fmt=webp', alt: 'Hyundai Surround View Monitor illustration' },
  { match: /safe exit warning|sew/, src: 'https://s7d1.scene7.com/is/image/hyundai/SEA:16-9?wid=640&hei=360&qlt=85,0&fmt=webp', alt: 'Hyundai Safe Exit Warning illustration' },
  { match: /rear occupant alert|roa/, src: 'https://s7d1.scene7.com/is/image/hyundai/ROA:16-9?wid=640&hei=360&qlt=85,0&fmt=webp', alt: 'Hyundai Rear Occupant Alert illustration' },
  { match: /advanced rear occupant alert|advanced roa|uroa/, src: 'https://s7d1.scene7.com/is/image/hyundai/UROA:16-9?wid=640&hei=360&qlt=85,0&fmt=webp', alt: 'Hyundai Advanced Rear Occupant Alert illustration' },
  { match: /high beam assist|hba/, src: 'https://s7d1.scene7.com/is/image/hyundai/HBA:16-9?wid=640&hei=360&qlt=85,0&fmt=webp', alt: 'Hyundai High Beam Assist illustration' },
  { match: /rear cross traffic|rcca/, src: 'https://s7d1.scene7.com/is/image/hyundai/RCCA:16-9?wid=640&hei=360&qlt=85,0&fmt=webp', alt: 'Hyundai Rear Cross-Traffic Collision-Avoidance Assist illustration' },
  { match: /remote smart parking|rspa|parking distance warning/, src: 'https://s7d1.scene7.com/is/image/hyundai/RSPA2:16-9?wid=640&hei=360&qlt=85,0&fmt=webp', alt: 'Hyundai Remote Smart Parking Assist illustration' },
  { match: /parking collision avoidance|pca/, src: 'https://s7d1.scene7.com/is/image/hyundai/PCA-R:16-9?wid=640&hei=360&qlt=85,0&fmt=webp', alt: 'Hyundai Parking Collision-Avoidance Assist illustration' },
  { match: /forward attention|faw/, src: 'https://s7d1.scene7.com/is/image/hyundai/FAW:16-9?wid=640&hei=360&qlt=85,0&fmt=webp', alt: 'Hyundai Forward Attention Warning illustration' },
]

const getPowertrainLabel = (powertrain: string) => {
  const normalized = powertrain.toLowerCase()

  if (normalized.includes('plug-in')) {
    return 'Plug-in Hybrid'
  }
  if (normalized.includes('hybrid')) {
    return 'Hybrid'
  }
  if (normalized.includes('electric') || normalized.includes('ev')) {
    return 'Electric'
  }

  return 'Gas'
}

const inferSpecIcon = (value: string): IconName => {
  const normalized = value.toLowerCase()

  if (normalized.includes('mpg') || normalized.includes('combined') || normalized.includes('highway')) {
    return 'efficiency'
  }
  if (normalized.includes('awd') || normalized.includes('fwd') || normalized.includes('drivetrain')) {
    return 'drivetrain'
  }
  if (normalized.includes('seat') || normalized.includes('leather')) {
    return 'seating'
  }
  if (normalized.includes('cargo')) {
    return 'cargo'
  }
  if (normalized.includes('display') || normalized.includes('wireless') || normalized.includes('bluetooth') || normalized.includes('apple carplay')) {
    return 'technology'
  }
  if (normalized.includes('engine') || normalized.includes('hybrid') || normalized.includes('electric')) {
    return 'powertrain'
  }

  return 'default'
}

const buildFamilyTrimDescription = (trim: FamilyTrim) => trim.keySpecs[0] ?? trim.blurb

const buildFamilyTrimHighlights = (trim: FamilyTrim) =>
  (trim.keySpecs.length > 1 ? trim.keySpecs.slice(1) : trim.keySpecs).slice(0, 5)

const buildTrimSwatches = (color: string) => {
  const normalized = color.toLowerCase()

  let lead = '#9aa6b2'
  if (normalized.includes('white')) {
    lead = '#f5f5f2'
  } else if (normalized.includes('black')) {
    lead = '#1f2430'
  } else if (normalized.includes('gray') || normalized.includes('grey')) {
    lead = '#8b9099'
  } else if (normalized.includes('silver')) {
    lead = '#c7ccd3'
  } else if (normalized.includes('blue')) {
    lead = '#264d7e'
  } else if (normalized.includes('red')) {
    lead = '#9f2528'
  } else if (normalized.includes('green')) {
    lead = '#5d6c61'
  }

  return [lead, '#4a4f58', '#c7ccd3', '#0e2744', '#ece9e2']
}

function DetailIcon({ name }: { name: IconName }) {
  if (name === 'efficiency') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 14a8 8 0 1 1 16 0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M12 14l4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        <circle cx="12" cy="14" r="1.5" fill="currentColor" />
      </svg>
    )
  }

  if (name === 'powertrain') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="5" y="8" width="10" height="8" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <path d="M15 10h2l2 2v2h-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    )
  }

  if (name === 'seating') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M9 6v5a3 3 0 0 0 3 3h3v4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M7 18h10" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    )
  }

  if (name === 'cargo') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M6 8l6-3 6 3v8l-6 3-6-3z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
        <path d="M6 8l6 3 6-3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
      </svg>
    )
  }

  if (name === 'drivetrain') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="7" cy="16" r="2.2" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <circle cx="17" cy="16" r="2.2" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <path d="M9.2 16h5.6M12 8v8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    )
  }

  if (name === 'technology') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="6" y="4.5" width="12" height="15" rx="2" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <path d="M10 17h4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    )
  }

  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="3" fill="currentColor" />
    </svg>
  )
}

function FuelBadgeIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="4.5" y="6" width="7" height="12" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d="M11.5 9h2l2 2v5a1.5 1.5 0 0 0 3 0v-3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function AwardIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 4h8v3a4 4 0 0 1-8 0z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
      <path d="M9 14h6M10 17h4M12 11v3" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M8 5H5v1a3 3 0 0 0 3 3M16 5h3v1a3 3 0 0 1-3 3" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

const resolveSafetyMedia = (feature: NonNullable<Vehicle['safetyFeatures']>[number]) => {
  const lookup = `${normalizeLookupKey(feature.name)} ${normalizeLookupKey(feature.slug)}`
  return safetyMediaLibrary.find((entry) => entry.match.test(lookup)) ?? null
}

function HybridAdvantageIcon({ title }: { title: string }) {
  const lookup = normalizeLookupKey(title)

  if (lookup.includes('mpg')) {
    return (
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <path d="M7.5 25h2M10.5 16.5l2 2M30.5 25h2M20 14.5v-2" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        <path d="M18 24.5a2 2 0 1 0 2-2 2 2 0 0 0-2 2Zm1.1-1.5 2.4-5.2" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M6 28v-3.5A14 14 0 0 1 20 11a14 14 0 0 1 14 13.5V28H6Z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
        <path d="M24.8 4.8c.4 5.6 2.5 9.3 8 11.6 1.5.6 2.8.8 3.6.9-.2-3.1-.8-4.6-1.7-5.8-1.2-1.8-2.9-2.2-4.9-2.7-1.9-.5-3.8-1.1-5-4Z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      </svg>
    )
  }

  if (lookup.includes('regenerative')) {
    return (
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <circle cx="20" cy="20" r="8.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
        <circle cx="20" cy="20" r="2.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
        <path d="M20 11.5V8M20 32v-3.5M11.5 20H8M32 20h-3.5M14.1 14.1l-2.5-2.5M28.4 28.4l-2.5-2.5M28.4 11.6l-2.5 2.5M14.1 25.9l-2.5 2.5" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        <path d="M25 6l4.5 0-2.4 7.5h4L24 26l1.8-8H21L25 6Z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      </svg>
    )
  }

  if (lookup.includes('cost')) {
    return (
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <path d="M9 11.5h22v17H9zM13 15v-2.5M27 28.5V31M13 28.5V31M27 15v-2.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M20.2 23.8c1.8 0 3.1-.9 3.1-2.4 0-1.3-1-2-2.8-2.5-1.5-.4-2.1-.8-2.1-1.6 0-.8.7-1.5 2-1.5 1.1 0 1.9.3 2.4.6l.5-1.4a5.2 5.2 0 0 0-2.3-.6V13h-1.4v1.1c-1.7.3-2.8 1.4-2.8 2.8 0 1.5 1.1 2.2 2.9 2.7 1.4.4 2 .8 2 1.6 0 .8-.8 1.6-2.2 1.6-1 0-2-.4-2.7-.8l-.5 1.4c.6.4 1.7.8 2.8.9V26h1.4v-1.2Z" fill="currentColor" />
      </svg>
    )
  }

  if (lookup.includes('emissions')) {
    return (
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <path d="M25 8c2.4 5-1 10-5 12.5-3 2-6.3 2.7-9.4 1.7.5-6.6 5.2-12 14.4-14.2Z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
        <path d="M17 17c-1.8 1.2-3.3 3-4.3 5.2" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        <path d="M32 12c1.8 3.8-.7 8.3-3.8 10.3-2.2 1.5-4.8 2-7.1 1.2.4-5.3 4.1-9.7 10.9-11.5Z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      </svg>
    )
  }

  if (lookup.includes('performance')) {
    return (
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <rect x="7" y="8" width="9" height="20" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
        <path d="M10 12h3M10 16h3M10 20h3M10 24h3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        <path d="M20.5 28V12.5a2 2 0 0 1 2-2H28a2 2 0 0 1 2 2V28" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
        <path d="M28 14.5h2.2a1.3 1.3 0 0 1 1.3 1.3V26" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        <path d="M23.5 17.5h3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    )
  }

  return (
    <svg viewBox="0 0 40 40" aria-hidden="true">
      <path d="M20 9.5a10.5 10.5 0 0 1 10.5 10.5h3.8L28.5 26M20 30.5A10.5 10.5 0 0 1 9.5 20H5.7L11.5 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M20 30.5a10.5 10.5 0 0 0 10.5-10.5M20 9.5A10.5 10.5 0 0 0 9.5 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}

function ElectricAdvantageIcon({ title }: { title: string }) {
  const lookup = normalizeLookupKey(title)

  if (lookup.includes('state rebates')) {
    return (
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <path d="M7 20h21l5.5 5.5L28 31H7z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
        <circle cx="26.2" cy="20" r="2.8" fill="none" stroke="currentColor" strokeWidth="1.4" />
        <path d="M17.2 14.5v7M15 16.6c.7-.9 1.6-1.4 2.7-1.4 1.4 0 2.3.7 2.3 1.8 0 1.1-.9 1.6-2.4 1.9-1.3.3-2 .7-2 1.7 0 1 .9 1.8 2.3 1.8 1 0 2-.4 2.7-1.1" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    )
  }

  if (lookup.includes('gas pump')) {
    return (
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <rect x="12" y="10" width="10.5" height="18" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.4" />
        <path d="M14.5 13h5.5v4.5h-5.5zM22.5 14h3.2l2.8 2.8V27a2 2 0 0 0 4 0v-6.2c0-.7-.3-1.4-.8-1.9l-3.2-3.2" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M31 12.2l2.2-2.2" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    )
  }

  if (lookup.includes('oil changes')) {
    return (
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <circle cx="20" cy="20" r="11.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
        <path d="M11.8 28.2 28.2 11.8" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        <path d="M12.2 19.5h8.5l2.3-4.2h4.8v3.2h-2.3l-2.4 4.2h-11Z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      </svg>
    )
  }

  if (lookup.includes('zero tailpipe emissions')) {
    return (
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <path d="M20.8 10c3 6.6-1.3 12.4-6.4 15-2.4 1.2-4.8 1.7-7.2 1.2.4-7.3 5.8-13.6 13.6-16.2Z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
        <path d="M15.5 20.2c-1.7 1.7-3 3.8-4 6" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        <path d="M24.5 14.8c2.4 4.2.2 8.6-3 11-1.7 1.3-3.7 2-5.7 1.8.2-5.2 3.8-10.3 8.7-12.8Z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      </svg>
    )
  }

  if (lookup.includes('quick acceleration')) {
    return (
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <path d="M10 25a10 10 0 1 1 20 0" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        <path d="M20 25 27.5 17.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        <circle cx="20" cy="25" r="1.8" fill="currentColor" />
        <path d="M14 19.5v-2M26 19.5v-2M20 16v-2" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      </svg>
    )
  }

  if (lookup.includes('regenerative braking')) {
    return (
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <circle cx="20" cy="21" r="8.3" fill="none" stroke="currentColor" strokeWidth="1.4" />
        <circle cx="20" cy="21" r="3.3" fill="none" stroke="currentColor" strokeWidth="1.4" />
        <path d="M20 12.7V8.8M20 33.2v-3.8M11.7 21H7.8M32.2 21h-3.9" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
        <path d="M27.5 10.7 30.5 10l-.8 3" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M30.1 10.4a11.8 11.8 0 0 1 1.7 10.2" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
        <path d="M24.5 6.8c-1.4-.7-3-.9-4.5-.9-5.8 0-10.7 4.1-11.7 9.6" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      </svg>
    )
  }

  if (lookup.includes('supercharger') || lookup.includes('charging')) {
    return (
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <path d="M15 9h10v8h2.5c2.5 0 4.5 2 4.5 4.5v8.5h-17.5Z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
        <path d="M18.5 13.5h3M18.5 17h3M21.5 24l-3.5 5h3l-1 4 4.5-6h-3l1.2-3Z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    )
  }

  return (
    <svg viewBox="0 0 40 40" aria-hidden="true">
      <circle cx="20" cy="20" r="11" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path d="M20 12v8l5 3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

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
  const location = useLocation()
  const offersSectionRef = useRef<HTMLElement | null>(null)
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(null)
  const [activeSafetyPage, setActiveSafetyPage] = useState(0)
  const [activeTrimPage, setActiveTrimPage] = useState(0)
  const vehicle = vehicles.find((entry) => entry.id === id) ?? null
  const hasOffers = Boolean(vehicle?.offers?.length)

  // Links such as /vehicles/tucson-2026#offers (card badge, carousel, chatbot) jump to the offers.
  useEffect(() => {
    if (location.hash === '#offers' && hasOffers) {
      offersSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }, [location.hash, hasOffers, id])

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
  const offers = sortOffers(vehicle.offers ?? [])
  const offerRegions = Array.from(new Set(offers.map((offer) => offer.region)))
  const baseModel = vehicle.baseModelId
  const variants = vehicles
    .filter((entry) => entry.baseModelId === baseModel)
    .sort((left, right) => left.msrp - right.msrp)
  const familyTrims = variants
    .flatMap<FamilyTrim>((variant) =>
      (variant.trims ?? []).map((trim) => ({
        key: `${variant.id}-${trim.name}-${trim.msrp}`,
        name: trim.name,
        msrp: trim.msrp,
        keySpecs: trim.keySpecs,
        vehicleId: variant.id,
        vehicleModel: variant.model,
        vehicleColor: variant.color,
        powertrain: variant.powertrain,
        blurb: variant.blurb,
      })),
    )
    .sort((left, right) => left.msrp - right.msrp || left.name.localeCompare(right.name))
  const trimFamilyLabel = formatBaseModelLabel(baseModel)
  const trimPowertrainOptions = Array.from(new Set(['All', ...variants.map((variant) => getPowertrainLabel(variant.powertrain))]))
  const safetyFeatures = vehicle.safetyFeatures ?? []
  const safetyPageCount = Math.max(1, Math.ceil(safetyFeatures.length / 3))
  const safeActiveSafetyPage = Math.min(activeSafetyPage, Math.max(0, safetyPageCount - 1))
  const visibleSafetyFeatures = safetyFeatures.slice(safeActiveSafetyPage * 3, safeActiveSafetyPage * 3 + 3)
  const trimPageCount = Math.max(1, Math.ceil(familyTrims.length / 3))
  const safeActiveTrimPage = Math.min(activeTrimPage, Math.max(0, trimPageCount - 1))
  const visibleFamilyTrims = familyTrims.slice(safeActiveTrimPage * 3, safeActiveTrimPage * 3 + 3)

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

      {offers.length > 0 ? (
        <section className="vehicle-detail-section vehicle-offers-section" id="offers" ref={offersSectionRef}>
          <div className="section-heading section-heading--detail">
            <div>
              <p className="eyebrow">Offers</p>
              <h2>Current offers</h2>
            </div>
          </div>
          <div className="vehicle-offer-grid">
            {offers.map((offer, index) => {
              const validTo = formatOfferDate(offer.validTo)
              return (
                <article className="vehicle-offer-card" key={`${offer.offerType}-${offer.title}-${offer.variant ?? ''}-${index}`}>
                  <span className={`vehicle-offer-card__type vehicle-offer-card__type--${offer.offerType}`}>
                    {offerTypeLabels[offer.offerType]}
                  </span>
                  <strong>{describeOffer(offer)}</strong>
                  <p>
                    {[offer.modelYear, offer.variant ?? 'All trims'].filter(Boolean).join(' · ')}
                  </p>
                  {validTo ? <small>Valid through {validTo}</small> : null}
                </article>
              )
            })}
          </div>
          <p className="vehicle-offers-note">
            Offers shown for {offerRegions.join(', ')}. Offers vary by region, are for well-qualified buyers and are subject to change.{' '}
            <a href={offers[0].sourceUrl} target="_blank" rel="noopener noreferrer">
              See full offer details on hyundaiusa.com
            </a>
          </p>
        </section>
      ) : null}

      {keySpecs.length > 0 ? (
        <section className="vehicle-detail-section">
          <div className="section-heading section-heading--detail">
            <div>
              <p className="eyebrow">Overview</p>
              <h2>What to know at a glance</h2>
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

      {vehicle.hybridAdvantages && vehicle.hybridAdvantages.length > 0 ? (
        <section className="vehicle-detail-section">
          <div className="section-heading section-heading--detail">
            <div>
              <p className="eyebrow">Hybrid</p>
              <h2>Why choose hybrid</h2>
            </div>
          </div>
            <div className="hybrid-advantage-grid">
            {vehicle.hybridAdvantages.map((advantage) => (
                <article className="hybrid-advantage-tile" key={advantage.title}>
                  <span className="hybrid-advantage-tile__icon" aria-hidden="true">
                    <HybridAdvantageIcon title={advantage.title} />
                  </span>
                  <div className="hybrid-advantage-tile__copy">
                    <strong>{advantage.title}</strong>
                    <p>{advantage.description}</p>
                  </div>
                </article>
              ))}
            </div>
          </section>
        ) : null}

        {vehicle.electricAdvantages && vehicle.electricAdvantages.length > 0 ? (
          <section className="vehicle-detail-section">
            <div className="section-heading section-heading--detail">
              <div>
                <p className="eyebrow">Electric</p>
                <h2>Why choose electric</h2>
              </div>
            </div>
            <div className="electric-advantage-grid">
              {vehicle.electricAdvantages.map((advantage) => (
                <article className="electric-advantage-tile" key={advantage.title}>
                  <span className="electric-advantage-tile__icon" aria-hidden="true">
                    <ElectricAdvantageIcon title={advantage.title} />
                  </span>
                  <div className="electric-advantage-tile__copy">
                    <strong>{advantage.title}</strong>
                    <p>{advantage.description}</p>
                  </div>
                </article>
              ))}
            </div>
          </section>
        ) : null}

      {familyTrims.length > 0 ? (
        <section className="vehicle-detail-section">
          <div className="section-heading section-heading--detail">
            <div>
              <p className="eyebrow">Trims</p>
              <h2>Trim walkthrough</h2>
            </div>
          </div>
          <div className="trim-walkthrough__toolbar" aria-hidden="true">
            <div className="trim-walkthrough__meta">
              <span className="trim-walkthrough__count">{familyTrims.length} {trimFamilyLabel} trims</span>
              <div className="trim-walkthrough__filters">
                {trimPowertrainOptions.map((option, index) => (
                  <span className={`trim-walkthrough__filter ${index === 0 ? 'is-active' : ''}`} key={option}>
                    {option}
                  </span>
                ))}
              </div>
            </div>
            <button className="trim-walkthrough__chooser" type="button">Help me choose a trim</button>
          </div>
          <div className="trim-showcase-grid">
            {visibleFamilyTrims.map((trim) => (
              <article className="trim-showcase-card" key={trim.key}>
                <div className="trim-showcase-card__header">
                  <div className="trim-showcase-card__fuel">
                    <FuelBadgeIcon />
                    <span>{getPowertrainLabel(trim.powertrain)}</span>
                  </div>
                  <strong>{trim.name}</strong>
                  <small>{trim.vehicleModel}</small>
                  <p>{buildFamilyTrimDescription(trim)}</p>
                </div>
                <div className="trim-showcase-card__pricing">
                  <span>Starting MSRP</span>
                  <strong>{formatCurrency(trim.msrp)}</strong>
                </div>
                <div className="trim-showcase-card__swatches" aria-label={`${trim.name} exterior color swatches`}>
                  {buildTrimSwatches(trim.vehicleColor).map((swatch, index) => (
                    <span className="trim-showcase-card__swatch" key={`${trim.name}-swatch-${index}`} style={{ backgroundColor: swatch }} />
                  ))}
                </div>
                <div className="trim-showcase-card__specs">
                  <p>Key specifications</p>
                  <ul>
                    {buildFamilyTrimHighlights(trim).map((spec) => (
                      <li key={spec}>
                        <span className="detail-icon" aria-hidden="true">
                          <DetailIcon name={inferSpecIcon(spec)} />
                        </span>
                        <span>{spec}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="trim-showcase-card__actions">
                  <button className="trim-showcase-card__button trim-showcase-card__button--secondary" type="button">
                    Explore
                  </button>
                  <button className="trim-showcase-card__button trim-showcase-card__button--primary" type="button">
                    Build
                  </button>
                </div>
              </article>
            ))}
          </div>
          <div className="trim-carousel__footer">
            <button
              className="trim-carousel__arrow"
              type="button"
              aria-label="Previous trim cards"
              onClick={() => setActiveTrimPage((current) => (current === 0 ? trimPageCount - 1 : current - 1))}
            >
              &#8249;
            </button>
            <div className="trim-carousel__dots">
              {Array.from({ length: trimPageCount }, (_, index) => (
                <button
                  className={`trim-carousel__dot ${index === safeActiveTrimPage ? 'is-active' : ''}`}
                  key={`trim-dot-${index}`}
                  type="button"
                  aria-label={`Show trim page ${index + 1}`}
                  onClick={() => setActiveTrimPage(index)}
                />
              ))}
            </div>
            <button
              className="trim-carousel__arrow"
              type="button"
              aria-label="Next trim cards"
              onClick={() => setActiveTrimPage((current) => (current + 1) % trimPageCount)}
            >
              &#8250;
            </button>
          </div>
        </section>
      ) : null}

      {vehicle.safetyFeatures && vehicle.safetyFeatures.length > 0 ? (
        <section className="vehicle-detail-section">
          <div className="section-heading section-heading--detail">
            <div>
              <p className="eyebrow">Safety</p>
              <h2>Driver assistance and protection</h2>
            </div>
          </div>
          <div className="safety-carousel" aria-label="Hyundai SmartSense feature cards">
            <div className="safety-carousel__track">
              {visibleSafetyFeatures.map((feature) => {
                const media = resolveSafetyMedia(feature)

                return (
                  <article className="safety-feature-card" key={feature.slug}>
                    <div className="safety-feature-card__media">
                      {media ? (
                        <img
                          className="safety-feature-card__image"
                          src={media.src}
                          alt={media.alt}
                          loading="lazy"
                          decoding="async"
                        />
                      ) : null}
                    </div>
                    <div className="safety-feature-card__copy">
                      <span>{formatAvailabilityLabel(feature.availability)}</span>
                      <strong>{feature.name}</strong>
                      <p>{feature.description}</p>
                    </div>
                  </article>
                )
              })}
            </div>
            <div className="safety-carousel__footer">
              <button
                className="safety-carousel__arrow"
                type="button"
                aria-label="Previous safety features"
                onClick={() => setActiveSafetyPage((current) => (current === 0 ? safetyPageCount - 1 : current - 1))}
              >
                &#8249;
              </button>
              <div className="safety-carousel__dots">
                {Array.from({ length: safetyPageCount }, (_, index) => (
                  <button
                    className={`safety-carousel__dot ${index === safeActiveSafetyPage ? 'is-active' : ''}`}
                    key={`safety-dot-${index}`}
                    type="button"
                    aria-label={`Show safety feature page ${index + 1}`}
                    onClick={() => setActiveSafetyPage(index)}
                  />
                ))}
              </div>
              <button
                className="safety-carousel__arrow"
                type="button"
                aria-label="Next safety features"
                onClick={() => setActiveSafetyPage((current) => (current + 1) % safetyPageCount)}
              >
                &#8250;
              </button>
            </div>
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
          <div className="detail-list-grid detail-list-grid--awards">
            {vehicle.awards.map((award) => (
              <article className="detail-list-card detail-list-card--award" key={award.title}>
                <span className="award-icon" aria-hidden="true">
                  <AwardIcon />
                </span>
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
          <div className="faq-accordion" role="list">
            {vehicle.faqs.map((faq, index) => {
              const isOpen = openFaqIndex === index
              const triggerId = `vehicle-faq-trigger-${vehicle.id}-${index}`
              const panelId = `vehicle-faq-panel-${vehicle.id}-${index}`

              return (
                <article className={`faq-accordion__item ${isOpen ? 'is-open' : ''}`} key={faq.question} role="listitem">
                  <button
                    type="button"
                    className="faq-accordion__trigger"
                    id={triggerId}
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    onClick={() => setOpenFaqIndex(isOpen ? null : index)}
                  >
                    <span className="faq-accordion__icon" aria-hidden="true">
                      <span className="faq-accordion__icon-ring" />
                    </span>
                    <span className="faq-accordion__question">{faq.question}</span>
                    <span className="faq-accordion__chevron" aria-hidden="true">
                      <svg viewBox="0 0 24 24">
                        <path d="M7 10l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </span>
                  </button>
                  {isOpen ? (
                    <div className="faq-accordion__panel" id={panelId} role="region" aria-labelledby={triggerId}>
                      <p>{faq.answer}</p>
                    </div>
                  ) : null}
                </article>
              )
            })}
          </div>
        </section>
      ) : null}
    </section>
  )
}