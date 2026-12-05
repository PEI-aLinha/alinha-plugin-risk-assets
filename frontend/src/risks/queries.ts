import { useQuery } from '@tanstack/react-query'
import { ApiError, useApiMutation, useApiQuery, useHost } from '@alinha/plugin-sdk'
import {
  KEYS, type Asset, type Risk, type RiskInput, type RiskMatrixConfig, type RiskOwner, type RiskUpdate, type Roadmap,
  type RoadmapSummary,
} from './types'
import { useRoadmapFramework } from './roadmapFramework'

/** The API's largest page (ADR 0003). */
export const PAGE_SIZE = 100

type Page<T> = { items: T[]; total: number }

/** Reads every page of a list, in the server's order. The heat map and the most severe risk need all of them. */
async function allPages<T>(api: ReturnType<typeof useHost>['api'], path: string, signal: AbortSignal): Promise<T[]> {
  const items: T[] = []
  for (let page = 0; ; page++) {
    const result = await api<Page<T>>(`${path}?page=${page}&pageSize=${PAGE_SIZE}`, { signal })
    items.push(...result.items)
    if (result.items.length === 0 || items.length >= result.total) return items
  }
}

const isRegisterNotReleased = (e: unknown) =>
  e instanceof ApiError && e.status === 409 && e.problem?.code === 'ROADMAP_NOT_VALIDATED'

/**
 * The register, highest score first (the server's order; the UI never sorts or computes levels again). `null` while
 * the client may not read it yet: the consultant has not validated the roadmap (alinha#240).
 */
export function useAllRisks() {
  const { api } = useHost()
  return useQuery<Risk[] | null>({
    queryKey: [...KEYS.risks, 'all'],
    queryFn: async ({ signal }) => {
      try {
        return await allPages<Risk>(api, '/risk-assets/risks', signal)
      } catch (e) {
        if (isRegisterNotReleased(e)) return null
        throw e
      }
    },
  })
}

/** This organization's assets (the server filters by tenant), to choose the asset at risk and show its name. */
export function useAllAssets(enabled = true) {
  const { api } = useHost()
  return useQuery<Asset[]>({
    queryKey: [...KEYS.assets, 'all'],
    queryFn: ({ signal }) => allPages<Asset>(api, '/risk-assets/assets', signal),
    enabled,
  })
}

export const useRiskMatrix = () =>
  useApiQuery<RiskMatrixConfig>(KEYS.matrix, '/risk-assets/risk-matrix', { staleTime: Infinity })

export const useRiskOwners = () => useApiQuery<RiskOwner[]>(KEYS.owners, '/risk-assets/risk-owners')

export const useRegisterRisk = () =>
  useApiMutation<RiskInput, Risk>({ path: '/risk-assets/risks', invalidates: [KEYS.risks, KEYS.roadmap] })

export const useUpdateRisk = (id: string) =>
  useApiMutation<RiskUpdate, Risk>({ method: 'PUT', path: `/risk-assets/risks/${id}`, invalidates: [KEYS.risks, KEYS.roadmap] })

/**
 * The organization's current roadmap of the chosen framework ([useRoadmapFramework]; the server's default without
 * one), ranked by its risks (assessment plugin, `GET /assessment/roadmap`). Only for whoever has `roadmap:read`;
 * `null` when there is no roadmap yet (`404`).
 */
export function useRoadmap() {
  const { api, can } = useHost()
  const framework = useRoadmapFramework()
  const enabled = can('roadmap', 'read')
  const path = framework ? `/assessment/roadmap?framework=${encodeURIComponent(framework)}` : '/assessment/roadmap'
  return useQuery<Roadmap | null>({
    queryKey: [...KEYS.roadmap, framework ?? 'default'],
    queryFn: async ({ signal }) => {
      try {
        return await api<Roadmap>(path, { signal })
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) return null
        throw e
      }
    },
    enabled,
  })
}

/**
 * The frameworks that have a roadmap (`GET /assessment/roadmaps`), NIS2/QNRCS first. Empty when the list cannot be
 * read: the register then works on the default roadmap, as before roadmaps were per framework.
 */
export function useRoadmaps() {
  const { api, can } = useHost()
  return useQuery<RoadmapSummary[]>({
    queryKey: [...KEYS.roadmaps],
    queryFn: async ({ signal }) => {
      try {
        return await api<RoadmapSummary[]>('/assessment/roadmaps', { signal })
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) return []
        throw e
      }
    },
    enabled: can('roadmap', 'read'),
  })
}
