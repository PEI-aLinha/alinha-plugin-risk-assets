import { useQuery } from '@tanstack/react-query'
import { useApiMutation, useApiQuery, useHost } from '@alinha/plugin-sdk'
import { allPages } from '../allPages'
import { KEYS, type Risk, type RiskInput, type RiskMatrixConfig, type RiskOwner, type RiskUpdate } from './types'

/** The register, highest score first (the server's order; the UI never sorts or computes levels again). */
export function useAllRisks(enabled = true) {
  const { api } = useHost()
  return useQuery<Risk[]>({
    queryKey: [...KEYS.risks, 'all'],
    queryFn: ({ signal }) => allPages<Risk>(api, '/risk-assets/risks', signal),
    enabled,
  })
}

/** This organization's assets: the inventory's query, shared so both pages read one cache entry. */
export { useAllAssets } from '../assets/queries'

export const useRiskMatrix = () =>
  useApiQuery<RiskMatrixConfig>(KEYS.matrix, '/risk-assets/risk-matrix', { staleTime: Infinity })

export const useRiskOwners = () => useApiQuery<RiskOwner[]>(KEYS.owners, '/risk-assets/risk-owners')

export const useRegisterRisk = () =>
  useApiMutation<RiskInput, Risk>({ path: '/risk-assets/risks', invalidates: [KEYS.risks] })

export const useUpdateRisk = (id: string) =>
  useApiMutation<RiskUpdate, Risk>({ method: 'PUT', path: `/risk-assets/risks/${id}`, invalidates: [KEYS.risks] })
