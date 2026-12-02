import type { ReactNode } from 'react'
import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'
import { PluginHostContext, type PluginHost } from '@alinha/plugin-sdk'
import { useAllServices } from './queries'
import { fakeApi } from '../test/renderWithHost'
import type { CriticalService } from './types'

const service = (n: number): CriticalService => ({
  id: `s${n}`, version: 0, name: `Serviço ${n}`, description: null, owner: 'Direção', criticality: 'low',
  createdAt: '2026-11-20T10:00:00Z', updatedAt: '2026-11-20T10:00:00Z',
})

describe('useAllServices', () => {
  it('reads every page, so more than 100 services all count', async () => {
    const all = Array.from({ length: 150 }, (_, i) => service(i))
    const api = fakeApi({
      '/risk-assets/services?page=0&pageSize=100': { items: all.slice(0, 100), page: 0, pageSize: 100, total: 150 },
      '/risk-assets/services?page=1&pageSize=100': { items: all.slice(100), page: 1, pageSize: 100, total: 150 },
    })
    const host = { api, can: () => true } as unknown as PluginHost
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}><PluginHostContext.Provider value={host}>{children}</PluginHostContext.Provider></QueryClientProvider>
    )

    const { result } = renderHook(() => useAllServices(), { wrapper })

    await waitFor(() => expect(result.current.data).toHaveLength(150))
    expect(api).toHaveBeenCalledTimes(2)
  })
})
