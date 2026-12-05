import type { components } from '@alinha/api-client'
import { KEYS } from '../risks/types'

export { ASSET_TYPE_LABEL } from '../risks/types'

export type Asset = components['schemas']['Asset']
export type AssetInput = components['schemas']['AssetInput']
export type AssetUpdate = components['schemas']['AssetUpdate']
export type AssetType = components['schemas']['AssetType']
export type Criticality = components['schemas']['Criticality']
export type CriticalService = components['schemas']['CriticalService']
export type CriticalServiceInput = components['schemas']['CriticalServiceInput']
export type CriticalServiceUpdate = components['schemas']['CriticalServiceUpdate']

/**
 * Query keys of the inventory. `assets` is the risk register's key too, so saving an asset refreshes the asset names
 * the risks page shows.
 */
export const ASSET_KEYS = {
  assets: KEYS.assets,
  services: ['risk-assets', 'services'] as const,
}

/** The criticality options, highest first, as the prototype's forms list them. */
export const CRITICALITY_OPTIONS: { value: Criticality; label: string }[] = [
  { value: 'high', label: 'Alta' },
  { value: 'medium', label: 'Média' },
  { value: 'low', label: 'Baixa' },
]
