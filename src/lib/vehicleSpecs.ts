import type { Vehicle } from '../data/hyundaiData'
import type { VehicleSpecKey } from '../../shared/vehicleSpecs'

export type VehicleSpecRow = {
  key: VehicleSpecKey
  label: string
  getValue: (vehicle: Vehicle) => string
}

const MISSING_SPEC_VALUE = '-'

const formatBooleanSpec = (value: boolean | undefined, trueLabel = 'Available') => {
  if (value === undefined) {
    return MISSING_SPEC_VALUE
  }

  return value ? trueLabel : 'No'
}

export const resolveBlindSpotCollisionWarning = (vehicle: Vehicle) => {
  if (vehicle.blindSpotCollisionWarning !== undefined) {
    return vehicle.blindSpotCollisionWarning
  }

  return vehicle.safetyFeatures?.some((feature) => /blind-spot/i.test(feature.name))
}

export const vehicleSpecRows: VehicleSpecRow[] = [
  { key: 'powertrain', label: 'Powertrain', getValue: (vehicle) => vehicle.powertrain },
  { key: 'engineDescription', label: 'Engine / system', getValue: (vehicle) => vehicle.engineDescription ?? '-' },
  { key: 'horsepower', label: 'Horsepower', getValue: (vehicle) => (vehicle.horsepower ? `${vehicle.horsepower} hp` : '-') },
  { key: 'torque', label: 'Torque', getValue: (vehicle) => vehicle.torque ?? '-' },
  { key: 'electricMotorOutput', label: 'Electric motor output', getValue: (vehicle) => vehicle.electricMotorOutput ?? '-' },
  { key: 'towingCapacity', label: 'Towing capacity', getValue: (vehicle) => vehicle.towingCapacity ?? '-' },
  { key: 'mpg', label: 'EPA-est. efficiency', getValue: (vehicle) => vehicle.mpg ?? '-' },
  { key: 'drivetrain', label: 'Drivetrain', getValue: (vehicle) => vehicle.drivetrain ?? '-' },
  { key: 'seating', label: 'Seating capacity', getValue: (vehicle) => (vehicle.seating ? `${vehicle.seating}` : '-') },
  { key: 'cargoVolume', label: 'Cargo volume', getValue: (vehicle) => vehicle.cargoVolume ?? '-' },
  { key: 'interiorVolume', label: 'Total interior volume', getValue: (vehicle) => vehicle.interiorVolume ?? '-' },
  { key: 'wheelSize', label: 'Wheel size', getValue: (vehicle) => vehicle.wheelSize ?? '-' },
  { key: 'wirelessCharging', label: 'Wireless device charging', getValue: (vehicle) => formatBooleanSpec(vehicle.wirelessCharging) },
  { key: 'androidAutoCarPlay', label: 'Apple CarPlay / Android Auto', getValue: (vehicle) => vehicle.androidAutoCarPlay ?? '-' },
  { key: 'bluelinkStatus', label: 'Bluelink connectivity', getValue: (vehicle) => vehicle.bluelinkStatus ?? '-' },
  {
    key: 'blindSpotCollisionWarning',
    label: 'Blind-Spot Collision Warning',
    getValue: (vehicle) => formatBooleanSpec(resolveBlindSpotCollisionWarning(vehicle), 'Standard or available'),
  },
]

const vehicleSpecPromptMatchers: Array<{ keys: VehicleSpecKey[]; pattern: RegExp }> = [
  { keys: ['wirelessCharging'], pattern: /wireless(?: device)? charging|wireless charger|phone charging|charging pad/i },
  { keys: ['androidAutoCarPlay'], pattern: /apple carplay|android auto|carplay/i },
  { keys: ['bluelinkStatus'], pattern: /bluelink|remote services|connected services|connectivity/i },
  { keys: ['blindSpotCollisionWarning'], pattern: /blind[ -]?spot(?: collision warning)?|bscw/i },
  { keys: ['cargoVolume'], pattern: /cargo(?: space| volume| room)?|trunk space|storage space/i },
  { keys: ['interiorVolume'], pattern: /interior volume|passenger volume|cabin volume/i },
  { keys: ['wheelSize'], pattern: /wheel size|rim size|wheel diameter|\bwheels?\b/i },
  { keys: ['seating'], pattern: /seating|seats?|passengers?|rows?\b/i },
  { keys: ['horsepower'], pattern: /horsepower|\bhp\b/i },
  { keys: ['torque'], pattern: /torque/i },
  { keys: ['electricMotorOutput'], pattern: /electric motor output|motor output/i },
  { keys: ['towingCapacity'], pattern: /towing(?: capacity)?/i },
  { keys: ['drivetrain'], pattern: /drivetrain|all-wheel drive|front-wheel drive|rear-wheel drive|\bawd\b|\bfwd\b|\brwd\b|\bhtrac\b/i },
  { keys: ['powertrain'], pattern: /powertrain|powertrain type/i },
  { keys: ['engineDescription'], pattern: /engine(?: description)?|what engine|engine specs?/i },
  { keys: ['mpg'], pattern: /epa|efficiency|mpg|fuel economy|battery range|electric range|all-electric range|\brange\b/i },
  {
    keys: ['engineDescription', 'horsepower', 'torque', 'electricMotorOutput', 'towingCapacity', 'mpg', 'drivetrain'],
    pattern: /performance of|tell me the performance|what(?:'s| is) the performance|performance specs?/i,
  },
]

export const getVehicleSpecRow = (key: VehicleSpecKey) =>
  vehicleSpecRows.find((row) => row.key === key) ?? null

export const hasMeaningfulVehicleSpecValue = (value: string) => value.trim() !== '' && value.trim() !== MISSING_SPEC_VALUE

export const getVisibleVehicleSpecRows = (vehicles: Vehicle[], keys?: VehicleSpecKey[]) => {
  const candidateRows = keys
    ? keys.map(getVehicleSpecRow).filter((row): row is VehicleSpecRow => Boolean(row))
    : vehicleSpecRows

  return candidateRows.filter((row) => vehicles.some((vehicle) => hasMeaningfulVehicleSpecValue(row.getValue(vehicle))))
}

export const detectVehicleSpecKeys = (prompt: string) => {
  const detected = new Set<VehicleSpecKey>()

  for (const matcher of vehicleSpecPromptMatchers) {
    if (!matcher.pattern.test(prompt)) {
      continue
    }

    for (const key of matcher.keys) {
      detected.add(key)
    }
  }

  return vehicleSpecRows
    .map((row) => row.key)
    .filter((key) => detected.has(key))
}

const describeVehicleSet = (vehicles: Vehicle[]) => {
  if (vehicles.length === 1) {
    const vehicle = vehicles[0]
    return `the ${vehicle.year} ${vehicle.model}`
  }

  const models = vehicles.map((vehicle) => vehicle.model)
  return models.length === 2
    ? `${models[0]} and ${models[1]}`
    : `${models.slice(0, -1).join(', ')}, and ${models.at(-1)}`
}

export const buildHighlightedVehicleSpecResponse = (vehicles: Vehicle[], highlightedSpecs: VehicleSpecKey[]) => {
  const rows = getVisibleVehicleSpecRows(vehicles, highlightedSpecs)

  if (vehicles.length === 0 || rows.length === 0) {
    return 'I found the vehicle, but I could not resolve a published spec value to show for that request.'
  }

  const intro = `Here ${rows.length === 1 ? 'is' : 'are'} the ${rows.length === 1 ? rows[0].label.toLowerCase() : 'requested specs'} for ${describeVehicleSet(vehicles)}.`
  const sections = rows.map((row) => {
    if (vehicles.length === 1) {
      return `- ${row.label}: ${row.getValue(vehicles[0])}`
    }

    const values = vehicles.map((vehicle) => `  ${vehicle.model}: ${row.getValue(vehicle)}`)
    return [`- ${row.label}:`, ...values].join('\n')
  })

  return [intro, '', ...sections].join('\n')
}

export const buildDefaultPerformanceSpecResponse = (vehicle: Vehicle) =>
  buildHighlightedVehicleSpecResponse(
    [vehicle],
    ['mpg', 'horsepower', 'torque', 'electricMotorOutput', 'towingCapacity', 'drivetrain'],
  )