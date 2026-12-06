import { useHost, type SearchEntry } from '@alinha/plugin-sdk'
import { useAllAssets, useAllRisks } from './risks/queries'
import { clientTitle } from './risks/types'

/**
 * What the shell's search (⌘K) finds here: the organization's assets and, for whoever may read the register, its risks.
 * Runs only while the search is open (the shell mounts it then), and reads the lists the pages already cache.
 */
export function useRiskAssetsSearch(): SearchEntry[] {
  const { can } = useHost()
  const canAssets = can('asset')
  const canRisks = can('risk')
  const assets = useAllAssets(canAssets)
  const risks = useAllRisks(canRisks)
  return [
    ...(canAssets ? assets.data ?? [] : []).map((a) => ({ id: `asset-${a.id}`, label: a.name, hint: 'Ativo', group: 'Ativos', to: 'assets' })),
    ...(canRisks ? risks.data ?? [] : []).map((r) => ({ id: `risk-${r.id}`, label: clientTitle(r), hint: r.plainLanguage ? r.threat : 'Risco', group: 'Riscos', to: `risks?risk=${r.id}` })),
  ]
}
