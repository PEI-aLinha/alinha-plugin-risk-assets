import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { PluginHostContext, type PluginHost } from '@alinha/plugin-sdk'
import { describe, expect, it } from 'vitest'
import { useRiskAssetsSearch } from './search'

const page = (items: unknown[]) => ({ items, total: items.length })

function wrapper(permissions: string[]) {
  const api = async (path: string) => (path.startsWith('/risk-assets/assets')
    ? page([{ id: 'a1', name: 'Servidor de ficheiros' }])
    : page([{ id: 'r1', threat: 'Ransomware', plainLanguage: 'Perder os ficheiros' }]))
  const host = { api, can: (resource: string) => permissions.includes(resource) } as unknown as PluginHost
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <PluginHostContext.Provider value={host}>{children}</PluginHostContext.Provider>
    </QueryClientProvider>
  )
}

describe('useRiskAssetsSearch', () => {
  it('offers assets and risks to someone who may read both, a risk opening on its drawer', async () => {
    const { result } = renderHook(() => useRiskAssetsSearch(), { wrapper: wrapper(['asset', 'risk']) })
    await waitFor(() => expect(result.current).toHaveLength(2))
    expect(result.current).toContainEqual(expect.objectContaining({ label: 'Servidor de ficheiros', group: 'Ativos', to: 'assets' }))
    expect(result.current).toContainEqual(expect.objectContaining({ label: 'Perder os ficheiros', hint: 'Ransomware', group: 'Riscos', to: 'risks?risk=r1' }))
  })

  it('offers no risks to someone who may not read the register', async () => {
    const { result } = renderHook(() => useRiskAssetsSearch(), { wrapper: wrapper(['asset']) })
    await waitFor(() => expect(result.current).toHaveLength(1))
    expect(result.current.every((e) => e.group === 'Ativos')).toBe(true)
  })
})
