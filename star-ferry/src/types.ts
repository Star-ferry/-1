export type Visibility = 'private' | 'friends' | 'public'
export type MediaType = 'image' | 'video' | 'audio'

export interface Memory {
  id: string
  userId: string
  username: string
  placeId: string
  latitude: number
  longitude: number
  placeName: string
  content: string
  mediaType?: MediaType
  mediaUrl?: string
  memoryTime: string
  createdAt: string
  visibility: Visibility
  isLikedByMe: boolean
}

export interface PlacePoint {
  latitude: number
  longitude: number
  placeName: string
  placeId?: string
}

export type AppView = 'explore' | 'detail' | 'compose' | 'history'

export interface BaiduPoint {
  lng: number
  lat: number
}

export interface BaiduMapEvent {
  point: BaiduPoint
}

export interface BaiduMarker {
  addEventListener(name: 'click', listener: () => void): void
  getPosition(): BaiduPoint
}

export interface BaiduLabel {
  setStyle(styles: Record<string, string | number>): void
}

export interface BaiduMapInstance {
  centerAndZoom(point: unknown, zoom: number): void
  getCenter(): unknown
  getZoom(): number
  enableDragging(): void
  enableScrollWheelZoom(enabled: boolean): void
  addEventListener(name: 'click', listener: (event: BaiduMapEvent) => void): void
  clearOverlays(): void
  addOverlay(overlay: unknown): void
  panTo(point: unknown): void
}

export interface BaiduGeocoderResult {
  address?: string
  addressComponents?: {
    street?: string
    streetNumber?: string
    district?: string
    town?: string
  }
}

export interface BaiduMapNamespace {
  coordType?: string
  BMAP_COORD_GCJ02?: string
  Map: new (container: HTMLElement, options?: unknown) => BaiduMapInstance
  Point: new (longitude: number, latitude: number) => unknown
  Marker: new (point: unknown, options?: unknown) => BaiduMarker
  Label: new (text: string, options: { position: unknown; offset?: unknown }) => BaiduLabel
  Icon: new (url: string, size: unknown, options?: unknown) => unknown
  Size: new (width: number, height: number) => unknown
  Geocoder?: new () => {
    getLocation(point: unknown, callback: (result: BaiduGeocoderResult | null) => void): void
  }
  MercatorProjection?: new () => {
    mercatorToLngLat(point: unknown): BaiduPoint
  }
}

declare global {
  interface Window {
    BMapGL?: BaiduMapNamespace
    __starFerryBaiduMapReady?: () => void
  }
}
