import type { Asset, CriticalService } from '../assets/types'
import { page } from './fixtures'

/** The inventory as the Designated Officer filled it in: two services, an asset on both and one on none. */
export const BILLING: CriticalService = {
  id: 's1', version: 0, name: 'Faturação', description: null, owner: 'Direção financeira', criticality: 'high',
  createdAt: '2026-11-20T10:00:00Z', updatedAt: '2026-11-20T10:00:00Z',
}
export const PRODUCTION: CriticalService = { ...BILLING, id: 's2', name: 'Produção', owner: 'Diretor de produção' }

export const asset = (id: string, name: string, over: Partial<Asset> = {}): Asset => ({
  id, version: 1, name, type: 'server', description: null, owner: 'Equipa de TI', criticality: 'high', serviceIds: [], nextReviewOn: null,
  createdAt: '2026-11-20T10:00:00Z', updatedAt: '2026-11-20T10:00:00Z', ...over,
})
export const ERP = asset('a1', 'ERP', { type: 'application', serviceIds: ['s1', 's2'] })
export const NAS = asset('a2', 'NAS de cópias', { type: 'storage', criticality: 'medium' })

export const ASSET_LIST = '/risk-assets/assets?page=0&pageSize=100'
export const SERVICE_LIST = '/risk-assets/services?page=0&pageSize=100'

export const inventory = (over: Record<string, unknown> = {}) => ({
  [ASSET_LIST]: page([ERP, NAS]),
  [SERVICE_LIST]: page([BILLING, PRODUCTION]),
  ...over,
})
