import { useSearchParams } from 'react-router'
import { Layers, Plus } from 'lucide-react'
import { useHost } from '@alinha/plugin-sdk'
import {
  Avatar, Button, CriticalityBadge, DataTable, EmptyState, ErrorState, Note, PageHeader, SkeletonRows, initialsOf,
  type ColumnDef,
} from '@alinha/ui'
import { AssetDrawer } from './AssetDrawer'
import { AssetFilters } from './AssetFilters'
import { FILTER_KEYS, applyFilters, readFilters, serviceNames, type AssetFilterState } from './filterState'
import { useAllAssets, useAllServices } from './queries'
import { ASSET_TYPE_LABEL, type Asset, type CriticalService } from './types'

type Area = 'client' | 'consultant'

/** Writes [next] into the URL; null, '' and 'all' remove the key. */
type Update = (next: Record<string, string | null>) => void

function Person({ name }: { name: string }) {
  return (
    <span className="flex items-center gap-2">
      <Avatar initials={initialsOf(name)} size={28} />
      <span className="truncate">{name}</span>
    </span>
  )
}

function columns(services: CriticalService[]): ColumnDef<Asset>[] {
  return [
    { id: 'name', accessorFn: (a) => a.name, header: 'Ativo', cell: ({ row }) => <span className="font-bold">{row.original.name}</span>, meta: { width: 260 } },
    { id: 'type', accessorFn: (a) => ASSET_TYPE_LABEL[a.type], header: 'Tipo', cell: (c) => <span className="text-ink-soft">{c.getValue() as string}</span>, meta: { width: 170 } },
    { id: 'service', accessorFn: (a) => serviceNames(a, services), header: 'Serviço crítico', cell: (c) => <span className="text-ink-soft">{c.getValue() as string}</span>, meta: { width: 220 } },
    { id: 'owner', accessorFn: (a) => a.owner, header: 'Responsável', cell: ({ row }) => <Person name={row.original.owner} />, meta: { width: 200 } },
    { id: 'criticality', accessorFn: (a) => ['low', 'medium', 'high'].indexOf(a.criticality), header: 'Criticidade', cell: ({ row }) => <CriticalityBadge level={row.original.criticality} />, meta: { width: 120 } },
  ]
}

function AssetCard({ asset, services }: { asset: Asset; services: CriticalService[] }) {
  return (
    <div className="flex items-start gap-3">
      <div className="min-w-0 flex-1">
        <p className="font-bold">{asset.name}</p>
        <p className="text-sm text-ink-soft">{ASSET_TYPE_LABEL[asset.type]} · {serviceNames(asset, services)}</p>
        <p className="mt-1 text-xs text-muted">{asset.owner}</p>
      </div>
      <CriticalityBadge level={asset.criticality} />
    </div>
  )
}

/**
 * The asset inventory and its critical services (risk-assets#3, prototype screens 07/07b). The Designated Officer
 * fills it in; the consultant reads it to register risks.
 *
 * URL state: `?asset=<id>` opens an asset, `?new=1` adds one, `?services=1` opens the critical services, and the
 * filters `q`, `type`, `service`, `criticality`.
 */
function AssetsPage({ area }: { area: Area }) {
  const { can } = useHost()
  const consultant = area === 'consultant'
  const [params, setParams] = useSearchParams()
  const assets = useAllAssets()
  const services = useAllServices(can('critical-service'))
  const filters = readFilters(params)

  const update: Update = (next) =>
    setParams((current) => {
      const p = new URLSearchParams(current)
      for (const [k, v] of Object.entries(next)) {
        if (v === null || v === '' || v === 'all') p.delete(k)
        else p.set(k, v)
      }
      return p
    }, { replace: true, preventScrollReset: true })

  // Tens of assets per SME (#27): filtering on each render is cheap, no memo needed.
  const allServices = services.data ?? []
  const serviceName = (id: string) => allServices.find((s) => s.id === id)?.name ?? ''
  const visible = assets.data ? applyFilters(assets.data, filters, serviceName) : []

  const canCreate = !consultant && can('asset', 'create')
  const header = (
    <PageHeader
      title={consultant ? 'Ativos' : 'Ativos e serviços críticos'}
      subtitle={consultant ? 'Inventário preenchido pelo cliente. Use-o para registar os riscos.' : undefined}
      actions={canCreate ? <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => update({ new: '1' })}>Adicionar ativo</Button> : undefined}
    />
  )
  const note = <Note className="mb-6">Este inventário é a base da análise de riscos e da Lista de Ativos que a empresa tem de comunicar ao CNCS.</Note>

  if (assets.isError || services.isError) {
    return <>{header}{note}<ErrorState error={assets.error ?? services.error} onRetry={() => { void assets.refetch(); void services.refetch() }} /></>
  }
  if (!assets.data || (services.isPending && services.fetchStatus !== 'idle')) {
    return <>{header}{note}<SkeletonRows rows={5} label="A carregar o inventário…" /></>
  }

  const all = assets.data
  // An unknown id (removed, or another organization's) opens nothing.
  const selected = all.find((a) => a.id === params.get('asset')) ?? null
  return (
    <>
      {header}
      {note}
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <dl className="flex flex-wrap items-baseline gap-x-6 gap-y-2 text-[0.9375rem]" aria-label="Resumo do inventário">
            <div className="flex items-baseline gap-1.5">
              <dt className="sr-only">Ativos registados</dt>
              <dd>
                <strong className="font-extrabold">{all.length} {all.length === 1 ? 'ativo' : 'ativos'}</strong>{' '}
                <span className="text-ink-soft">{consultant ? '· registados pelo cliente' : '· registados por si'}</span>
              </dd>
            </div>
            <div className="flex items-baseline gap-1.5">
              <dt className="sr-only">Serviços críticos</dt>
              <dd>
                <Button variant="link" className="font-extrabold" icon={<Layers className="size-4" aria-hidden />} onClick={() => update({ services: '1' })}>
                  {allServices.length
                    ? `${allServices.length} ${allServices.length === 1 ? 'serviço crítico' : 'serviços críticos'}`
                    : 'Definir serviços críticos'}
                </Button>
              </dd>
            </div>
          </dl>
        </div>

        {all.length > 0 && (
          <AssetFilters value={filters} assets={all} services={allServices} shown={visible.length}
            onChange={(n: Partial<AssetFilterState>) => update(n as Record<string, string>)}
            onClear={() => update(Object.fromEntries(FILTER_KEYS.map((k) => [k, null])))} />
        )}

        <DataTable
          caption="Ativos da organização"
          data={visible}
          columns={columns(allServices)}
          getRowId={(a) => a.id}
          onRowClick={(a) => update({ asset: a.id })}
          rowLabel={(a) => `Abrir ${a.name}`}
          renderCard={(a) => <AssetCard asset={a} services={allServices} />}
          empty={all.length === 0
            ? (
                <EmptyState className="m-4" title="Ainda não há ativos registados"
                  action={canCreate ? <Button onClick={() => update({ new: '1' })}>Adicionar o primeiro ativo</Button> : undefined}>
                  Comece pelos sistemas sem os quais a empresa para: faturação, produção, email.
                </EmptyState>
              )
            : <p className="px-5 py-8 text-center text-sm text-ink-soft">Nenhum ativo corresponde aos filtros.</p>}
        />
      </div>

      {canCreate && params.get('new') === '1' && (
        <AssetDrawer key="new" asset={null} mode="new" services={allServices} onClose={() => update({ new: null })} />
      )}
      {/* Keyed by version: after a save elsewhere, the drawer opens on the data and version just read. */}
      {selected && (
        <AssetDrawer key={`${selected.id}-${selected.version}`} asset={selected} mode="view" services={allServices}
          onClose={() => update({ asset: null })} />
      )}
    </>
  )
}

export const ClientAssetsPage = () => <AssetsPage area="client" />
export const ConsultantAssetsPage = () => <AssetsPage area="consultant" />
