import type { ReactNode } from 'react'
import { render } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { vi } from 'vitest'
import { ApiError, PluginHostContext, type PluginHost } from '@alinha/plugin-sdk'
import { ToastProvider } from '@alinha/ui'

/** Roles as the shell's `can` sees them (RiskAssetsPlugin.rolePermissions, plus the core's `audit:read`). */
export const CONSULTANT = (resource: string, action = 'read') =>
  resource === 'risk' || resource === 'roadmap' || (['asset', 'critical-service', 'audit'].includes(resource) && action === 'read')
/** No `roadmap:read` until the consultant can validate the roadmap (assessment#8). */
export const RESPONSIBLE = (resource: string, action = 'read') =>
  resource !== 'roadmap' && (resource !== 'risk' || action === 'read')
/** No risk access and no `audit:read` (least privilege, docs/rbac.md). */
export const ANALYST = (resource: string, action = 'read') =>
  (resource === 'asset' && action !== 'delete') || (resource === 'critical-service' && action === 'read')

/** How long a test waits for a save to answer and the drawer to close (CI runners can be slow). */
export const SAVE_WAIT_MS = 5000

type Route = (path: string, init?: RequestInit) => unknown

/**
 * A fake `host.api` answering by path (query string included). A function answer gets the request; an Error is
 * thrown. Unknown paths fail the test.
 */
export function fakeApi(routes: Record<string, unknown | Route>) {
  return vi.fn(async (path: string, init?: RequestInit) => {
    const key = Object.keys(routes).find((k) => (init?.method ?? 'GET') + ' ' + path === k || path === k)
    if (!key) throw new ApiError(404, path, undefined, { code: 'TEST_UNKNOWN', detail: `Unexpected ${path}` })
    const answer = routes[key]
    const value = typeof answer === 'function' ? (answer as Route)(path, init) : answer
    if (value instanceof Error) throw value
    return structuredClone(value)
  }) as unknown as PluginHost['api'] & ReturnType<typeof vi.fn>
}

/** Renders `ui` at `url` (under `/portfolio/:org/`), with a fake shell host and toasts. */
export function renderWithHost(ui: ReactNode, { url = '/portfolio/acme/risks', host = {} }: { url?: string; host?: Partial<PluginHost> } = {}) {
  const fullHost: PluginHost = {
    tenantId: 't1',
    organization: { id: 't1', slug: 'acme', name: 'Componentes Águeda' },
    user: { id: 'u1', name: 'Marta Costa', roles: ['consultant'] },
    can: CONSULTANT,
    api: vi.fn(async () => { throw new Error('unexpected API call') }) as PluginHost['api'],
    reauthenticate: vi.fn(),
    ...host,
  }
  const router = createMemoryRouter([{ path: '*', element: ui }], { initialEntries: [url] })
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const view = render(
    <QueryClientProvider client={queryClient}>
      <PluginHostContext.Provider value={fullHost}>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </PluginHostContext.Provider>
    </QueryClientProvider>,
  )
  return { ...view, router, host: fullHost, queryClient }
}
