import { useQuery } from '@tanstack/react-query'
import { ApiError, useApiMutation, useApiQuery, useHost } from '@alinha/plugin-sdk'
import { allPages } from '../allPages'
import {
  KEYS, type Risk, type RiskExposureSummary, type RiskInput, type RiskMatrixConfig, type RiskOwner, type RiskScenarioDraft, type RiskUpdate, type Roadmap,
  type RoadmapSummary,
} from './types'
import { useRoadmapFramework } from './roadmapFramework'

const isRegisterNotReleased = (e: unknown) =>
  e instanceof ApiError && e.status === 409 && e.problem?.code === 'ROADMAP_NOT_VALIDATED'

/**
 * The register, highest score first (the server's order; the UI never sorts or computes levels again). `null` while
 * the client may not read it yet: the consultant has not validated the roadmap (alinha#240).
 */
export function useAllRisks(enabled = true, includeArchived = false) {
  const { api } = useHost()
  return useQuery<Risk[] | null>({
    queryKey: includeArchived ? [...KEYS.risks, 'all', 'archived'] : [...KEYS.risks, 'all'],
    queryFn: async ({ signal }) => {
      try {
        const path = includeArchived ? '/risk-assets/risks?includeArchived=true' : '/risk-assets/risks'
        return await allPages<Risk>(api, path, signal)
      } catch (e) {
        if (isRegisterNotReleased(e)) return null
        throw e
      }
    },
    enabled,
  })
}

/**
 * The total of the risks' own exposure estimates (the open ones). Under the register's key, so saving or closing a
 * risk refreshes it. `null` while the register is not released to the client yet.
 */
export function useRiskExposureSummary(enabled = true) {
  const { api } = useHost()
  return useQuery<RiskExposureSummary | null>({
    queryKey: [...KEYS.risks, 'exposure-summary'],
    queryFn: async ({ signal }) => {
      try {
        return await api<RiskExposureSummary>('/risk-assets/risks/exposure-summary', { signal })
      } catch (e) {
        if (isRegisterNotReleased(e)) return null
        throw e
      }
    },
    enabled,
  })
}

/** This organization's assets: the inventory's query, shared so both pages read one cache entry. */
export { useAllAssets } from '../assets/queries'

export const useRiskMatrix = () =>
  useApiQuery<RiskMatrixConfig>(KEYS.matrix, '/risk-assets/risk-matrix', { staleTime: Infinity })

export const useRiskOwners = () => useApiQuery<RiskOwner[]>(KEYS.owners, '/risk-assets/risk-owners')

export const useRegisterRisk = () =>
  useApiMutation<RiskInput, Risk>({ path: '/risk-assets/risks', invalidates: [KEYS.risks, KEYS.roadmap] })

export const useUpdateRisk = (id: string) =>
  useApiMutation<RiskUpdate, Risk>({ method: 'PUT', path: `/risk-assets/risks/${id}`, invalidates: [KEYS.risks, KEYS.roadmap] })

/** A status change (risk-assets#19): mark as treated, archive with a reason, or reopen. */
export type RiskStatusChange = { version: number } & (
  | { kind: 'treated' }
  | { kind: 'archive'; reason: string }
  | { kind: 'reopen' }
)

/** `POST /risks/{id}/<kind>`; the body is the version (and the reason when archiving). */
export const useChangeRiskStatus = (id: string) =>
  useApiMutation<RiskStatusChange, Risk>({
    path: ({ kind }) => `/risk-assets/risks/${id}/${kind}`,
    invalidates: [KEYS.risks],
  })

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

/**
 * An AI proposal for the risk's scenario, impact and mitigation (ADR 0011: ephemeral, nothing is stored). A POST with no
 * body that changes nothing, so it invalidates nothing; the person puts what they choose into the form and saves it.
 */
export const useRiskScenarioDraft = (id: string) =>
  useApiMutation<void, RiskScenarioDraft>({ path: `/risk-assets/risks/${id}/scenario-draft` })
