/** Homepage hero carousel slide, shared by the API and the React app. */
export type HeroSlide = {
  id: string
  variant: 'offer' | 'standard'
  eyebrow: string | null
  headline: string | null
  subhead: string | null
  body: string | null
  offers: Array<{ amount: string; details: string }>
  ctaLabel: string | null
  /** Absolute hyundaiusa.com URL, or an in-app path such as /vehicles/tucson-2026. */
  ctaHref: string | null
  desktopImageUrl: string
  mobileImageUrl: string | null
  legal: string | null
  /** 'contain' for vehicle cut-out images (generated offer slide); defaults to 'cover'. */
  imageFit?: 'cover' | 'contain'
}

export type HeroSlidesResponse = {
  source: 'database' | 'none'
  slides: HeroSlide[]
}
