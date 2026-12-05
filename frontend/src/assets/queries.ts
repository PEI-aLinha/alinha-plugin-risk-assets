import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useHost } from '@alinha/plugin-sdk'
import { allPages } from '../allPages'
import {
  ASSET_KEYS, type Asset, type AssetInput, type AssetUpdate, type CriticalService, type CriticalServiceInput,
  type CriticalServiceUpdate,
} from './types'

const ASSETS = '/risk-assets/assets'
const SERVICES = '/risk-assets/services'

/** This organization's assets (the server filters by tenant), by name. */
export function useAllAssets(enabled = true) {
  const { api } = useHost()
  return useQuery<Asset[]>({
    queryKey: [...ASSET_KEYS.assets, 'all'],
    queryFn: ({ signal }) => allPages<Asset>(api, ASSETS, signal),
    enabled,
  })
}

/** This organization's critical services, by name. */
export function useAllServices(enabled = true) {
  const { api } = useHost()
  return useQuery<CriticalService[]>({
    queryKey: [...ASSET_KEYS.services, 'all'],
    queryFn: ({ signal }) => allPages<CriticalService>(api, SERVICES, signal),
    enabled,
  })
}

const json = (method: string, body: unknown) => ({
  method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
})

/** Creates an asset, or updates the one with `id` (the body then carries `version` and every `serviceIds`). */
export function useSaveAsset() {
  const { api } = useHost()
  const client = useQueryClient()
  return useMutation<Asset, Error, { id?: string; body: AssetInput | AssetUpdate }>({
    mutationFn: ({ id, body }) => api<Asset>(id ? `${ASSETS}/${id}` : ASSETS, json(id ? 'PUT' : 'POST', body)),
    onSuccess: () => client.invalidateQueries({ queryKey: ASSET_KEYS.assets }),
  })
}

export function useDeleteAsset() {
  const { api } = useHost()
  const client = useQueryClient()
  return useMutation<void, Error, string>({
    mutationFn: (id) => api<void>(`${ASSETS}/${id}`, { method: 'DELETE' }),
    onSuccess: () => client.invalidateQueries({ queryKey: ASSET_KEYS.assets }),
  })
}

/**
 * Creates a critical service, or updates the one with `id`. Assets hold only service ids and the page looks the names
 * up in the services list, so re-reading the services is enough for a rename to show everywhere.
 */
export function useSaveService() {
  const { api } = useHost()
  const client = useQueryClient()
  return useMutation<CriticalService, Error, { id?: string; body: CriticalServiceInput | CriticalServiceUpdate }>({
    mutationFn: ({ id, body }) => api<CriticalService>(id ? `${SERVICES}/${id}` : SERVICES, json(id ? 'PUT' : 'POST', body)),
    onSuccess: () => client.invalidateQueries({ queryKey: ASSET_KEYS.services }),
  })
}

/** Removing a service unlinks it from its assets on the server, so the assets are read again. */
export function useDeleteService() {
  const { api } = useHost()
  const client = useQueryClient()
  return useMutation<void, Error, string>({
    mutationFn: (id) => api<void>(`${SERVICES}/${id}`, { method: 'DELETE' }),
    onSuccess: () => Promise.all([
      client.invalidateQueries({ queryKey: ASSET_KEYS.services }),
      client.invalidateQueries({ queryKey: ASSET_KEYS.assets }),
    ]),
  })
}
