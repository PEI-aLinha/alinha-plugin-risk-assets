import { ASSET_TYPE_LABEL, type Asset, type CriticalService } from './types'

/** The inventory filters, read from and written to the URL (so a filtered list can be shared or reloaded). */
export interface AssetFilterState {
  q: string
  type: string
  service: string
  criticality: string
}

export const ALL = 'all'
/** `service` value for the assets that support no critical service. */
export const NO_SERVICE = 'none'
export const FILTER_KEYS: Array<keyof AssetFilterState> = ['q', 'type', 'service', 'criticality']

export function readFilters(params: URLSearchParams): AssetFilterState {
  return {
    q: params.get('q') ?? '',
    type: params.get('type') ?? ALL,
    service: params.get('service') ?? ALL,
    criticality: params.get('criticality') ?? ALL,
  }
}

const normalize = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()

/** The assets that match [f]; the search covers the name, the type and the names of the services it supports. */
export function applyFilters(assets: Asset[], f: AssetFilterState, serviceName: (id: string) => string): Asset[] {
  const q = normalize(f.q.trim())
  return assets.filter((a) =>
    (!q || normalize(`${a.name} ${ASSET_TYPE_LABEL[a.type]} ${a.serviceIds.map(serviceName).join(' ')}`).includes(q)) &&
    (f.type === ALL || a.type === f.type) &&
    (f.service === ALL || (f.service === NO_SERVICE ? a.serviceIds.length === 0 : a.serviceIds.includes(f.service))) &&
    (f.criticality === ALL || a.criticality === f.criticality))
}

export function isFiltering(f: AssetFilterState): boolean {
  return !!f.q || f.type !== ALL || f.service !== ALL || f.criticality !== ALL
}

/** The names of the services [asset] supports, in the services list's order; "—" for none. */
export function serviceNames(asset: Asset, services: CriticalService[]): string {
  const names = services.filter((s) => asset.serviceIds.includes(s.id)).map((s) => s.name)
  return names.length ? names.join(', ') : '—'
}
