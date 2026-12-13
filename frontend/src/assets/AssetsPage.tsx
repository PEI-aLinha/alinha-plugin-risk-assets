import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { CirclePlus, Download, Layers, Plus, Upload } from 'lucide-react'
import { useHost } from '@alinha/plugin-sdk'
import {
  Avatar, Button, CriticalityBadge, DataTable, EmptyState, ErrorState, Note, PageHeader, RiskBadge, Segmented,
  SkeletonRows, initialsOf, usePaneMode, type ColumnDef,
} from '@alinha/ui'
import { PageAi, type AiQuestion } from '../PageAi'
import { useAllRisks } from '../risks/queries'
import { IntegrationSuggestions } from '../suggestions/IntegrationSuggestions'
import type { Risk } from '../risks/types'
import { AssetDrawer } from './AssetDrawer'
import { assetsCsv } from './assetCsv'
import { ImportDialog } from './ImportDialog'
import { downloadCsv } from '../risks/exportRisks'
import { registerRiskPath } from './AssetRisks'
import { ServiceMap } from './ServiceMap'
import { ServicesDrawer } from './ServicesDrawer'
import { AssetFilters } from './AssetFilters'
import { BulkBar } from './BulkBar'
import { FILTER_KEYS, applyFilters, readFilters, serviceNames, type AssetFilterState } from './filterState'
import { useAllAssets, useAllServices } from './queries'
import { VendorReview, isReviewOverdue } from './vendorReview'
import { ASSET_TYPE_LABEL, type Asset, type CriticalService } from './types'

const AI_QUESTIONS: readonly [AiQuestion, ...AiQuestion[]] = [
  { label: 'Resumir o inventário com IA', question: 'Resume-me, em poucas frases e em linguagem simples, os ativos da minha organização e os serviços críticos de que dependem.' },
  { label: 'Que ativos merecem atenção?', question: 'Que ativos da minha organização merecem mais atenção e porquê?' },
]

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

const LEVEL_ORDER = { low: 1, medium: 2, high: 3 } as const

/** The highest level among [assetId]'s risks, and how many there are. */
function topRisk(risks: Risk[], assetId: string): { level: Risk['level'] | null; count: number } {
  const mine = risks.filter((r) => r.assetId === assetId)
  const level = mine.reduce<Risk['level'] | null>((top, r) => (!top || LEVEL_ORDER[r.level] > LEVEL_ORDER[top] ? r.level : top), null)
  return { level, count: mine.length }
}

interface ColumnOptions {
  /** The register, when the reader has `risk:read`: adds the "Risco" column. */
  risks?: Risk[]
  /** The consultant's "Registar risco" link per row. */
  riskLink?: (asset: Asset) => string
}

function columns(services: CriticalService[], { risks, riskLink }: ColumnOptions = {}): ColumnDef<Asset>[] {
  const cols: ColumnDef<Asset>[] = [
    { id: 'name', accessorFn: (a) => a.name, header: 'Ativo', cell: ({ row }) => <span className="font-bold">{row.original.name}</span>, meta: { width: 260 } },
    { id: 'type', accessorFn: (a) => ASSET_TYPE_LABEL[a.type], header: 'Tipo', cell: ({ row, getValue }) => <><span className="text-ink-soft">{getValue() as string}</span><VendorReview asset={row.original} /></>, meta: { width: 170 } },
    { id: 'service', accessorFn: (a) => serviceNames(a, services), header: 'Serviço crítico', cell: (c) => <span className="text-ink-soft">{c.getValue() as string}</span>, meta: { width: 220 } },
    { id: 'owner', accessorFn: (a) => a.owner, header: 'Responsável', cell: ({ row }) => <Person name={row.original.owner} />, meta: { width: 200 } },
    { id: 'criticality', accessorFn: (a) => ['low', 'medium', 'high'].indexOf(a.criticality), header: 'Criticidade', cell: ({ row }) => <CriticalityBadge level={row.original.criticality} />, meta: { width: 120 } },
  ]
  if (risks) {
    cols.push({
      id: 'risk', header: 'Risco', meta: { width: 130 },
      accessorFn: (a) => { const t = topRisk(risks, a.id); return t.level ? LEVEL_ORDER[t.level] : 0 },
      cell: ({ row }) => {
        const { level, count } = topRisk(risks, row.original.id)
        return level
          ? <span className="inline-flex items-center gap-2"><RiskBadge level={level} /><span className="text-xs text-muted">{count}</span></span>
          : <span className="text-sm text-muted">Sem riscos</span>
      },
    })
  }
  if (riskLink) {
    cols.push({
      id: 'action', header: 'Ação', enableSorting: false, meta: { align: 'right' },
      cell: ({ row }) => (
        <Link to={riskLink(row.original)} onClick={(e) => e.stopPropagation()} aria-label={`Registar risco sobre ${row.original.name}`}
          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-[9px] px-2.5 py-1.5 text-sm font-bold text-brand hover:bg-brand-soft">
          <CirclePlus className="size-4" aria-hidden />Registar risco
        </Link>
      ),
    })
  }
  return cols
}

function AssetCard({ asset, services }: { asset: Asset; services: CriticalService[] }) {
  if (usePaneMode()) {
    // In the assistant's pane a vendor's review shows only when it is late.
    return (
      <div className="flex items-start gap-3" data-testid="pane-asset-row">
        <div className="min-w-0 flex-1">
          <p className="font-bold">{asset.name}</p>
          <p className="text-[0.8125rem] text-ink-soft">{[ASSET_TYPE_LABEL[asset.type], serviceNames(asset, services)].filter((part) => part !== '—').join(' · ')}</p>
          {isReviewOverdue(asset) && <VendorReview asset={asset} />}
          <p className="mt-0.5 text-xs text-muted">{asset.owner}</p>
        </div>
        <CriticalityBadge level={asset.criticality} />
      </div>
    )
  }
  return (
    <div className="flex items-start gap-3">
      <div className="min-w-0 flex-1">
        <p className="font-bold">{asset.name}</p>
        <p className="text-sm text-ink-soft">{ASSET_TYPE_LABEL[asset.type]} · {serviceNames(asset, services)}</p>
        <VendorReview asset={asset} />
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
 * URL state: `?asset=<id>` opens an asset, `?new=1` adds one, `?services=1` opens the critical services,
 * `?view=services` shows the assets by service, and the filters `q`, `type`, `service`, `criticality`.
 */
function AssetsPage({ area }: { area: Area }) {
  const { can, organization } = useHost()
  const inPane = usePaneMode()
  const consultant = area === 'consultant'
  const [params, setParams] = useSearchParams()
  const assets = useAllAssets()
  const services = useAllServices(can('critical-service'))
  const seeRisks = can('risk')
  const risks = useAllRisks(seeRisks)
  const filters = readFilters(params)
  const [picked, setPicked] = useState<string[]>([])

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
  const note = inPane ? null : <Note className="mb-6">Este inventário é a base da análise de riscos e da Lista de Ativos que a empresa tem de comunicar ao CNCS.</Note>

  // Only when there is nothing to show: a failed background read keeps the page (and any open drawer) as it was.
  if ((assets.isError && !assets.data) || (services.isError && !services.data)) {
    return <>{header}{note}<ErrorState error={assets.error ?? services.error} onRetry={() => { void assets.refetch(); void services.refetch() }} /></>
  }
  if (!assets.data || (services.isPending && services.fetchStatus !== 'idle')) {
    return <>{header}{note}<SkeletonRows rows={5} label="A carregar o inventário…" /></>
  }

  const all = assets.data
  // An unknown id (removed, or another organization's) opens nothing.
  const selected = all.find((a) => a.id === params.get('asset')) ?? null
  // Only the rows shown can stay selected: a bulk action must never reach rows a filter hides.
  const chosen = visible.filter((a) => picked.includes(a.id))
  const canSelect = !inPane && !consultant && can('asset', 'edit')
  const byService = !inPane && params.get('view') === 'services'
  const owners = [...new Set(all.map((a) => a.owner))].sort((a, b) => a.localeCompare(b, 'pt'))
  // Without the register, "Sem riscos" would be a claim we cannot make: the column and the map wait for it.
  const riskData = seeRisks ? risks.data ?? undefined : undefined
  const riskLevel = riskData ? (id: string) => topRisk(riskData, id).level : undefined
  return (
    <>
      {header}
      {note}
      {all.length > 0 && <PageAi questions={AI_QUESTIONS} />}
      <IntegrationSuggestions kind="asset" />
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
                    : can('critical-service', 'create') ? 'Definir serviços críticos' : 'Sem serviços críticos'}
                </Button>
              </dd>
            </div>
          </dl>
          {!inPane && <div className="flex flex-wrap items-center gap-2">
            {all.length > 0 && (
              <Button variant="secondary" size="sm" icon={<Download className="size-4" aria-hidden />}
                onClick={() => downloadCsv(`inventario-ativos-${organization?.slug ?? 'organizacao'}.csv`, assetsCsv(visible, allServices))}>
                Exportar CSV
              </Button>
            )}
            {canCreate && (
              <Button variant="secondary" size="sm" icon={<Upload className="size-4" aria-hidden />} onClick={() => update({ import: '1' })}>
                Importar CSV
              </Button>
            )}
          </div>}
        </div>

        {all.length > 0 && (
          <div className="flex flex-wrap items-start gap-2.5">
            <div className="min-w-0 flex-1 basis-[320px] max-w-full">
              <AssetFilters value={filters} assets={all} services={allServices} shown={visible.length}
                onChange={(n: Partial<AssetFilterState>) => update(n as Record<string, string>)}
                onClear={() => update(Object.fromEntries(FILTER_KEYS.map((k) => [k, null])))} />
            </div>
            {!inPane && <Segmented ariaLabel="Vista" value={byService ? 'services' : 'table'} onChange={(v) => update({ view: v === 'table' ? null : v })}
              options={[{ value: 'table', label: 'Tabela' }, { value: 'services', label: 'Por serviço' }]} />}
          </div>
        )}

        {seeRisks && risks.isError && !risks.data && (
          <Note>
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>Não foi possível ler os riscos.</span>
              <Button variant="link" onClick={() => void risks.refetch()}>Tentar de novo</Button>
            </span>
          </Note>
        )}
        {canSelect && !byService && chosen.length > 0 && <BulkBar selected={chosen} owners={owners} onDone={setPicked} />}
        {byService && all.length > 0 ? (
          <ServiceMap assets={visible} services={allServices} topRisk={riskLevel} onOpen={(a) => update({ asset: a.id })} />
        ) : <DataTable
          caption="Ativos da organização"
          pageSize={20}
          data={visible}
          columns={columns(allServices, {
            risks: riskData,
            riskLink: consultant && can('risk', 'edit') ? (a) => registerRiskPath(organization?.slug ?? '', a.id) : undefined,
          })}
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
          selected={canSelect ? chosen.map((a) => a.id) : undefined}
          onSelectedChange={canSelect ? setPicked : undefined}
          selectLabel={(a) => a.name}
        />}
      </div>

      {params.get('services') === '1' && can('critical-service') && (
        <ServicesDrawer services={allServices} assets={all} onClose={() => update({ services: null })} />
      )}
      {canCreate && params.get('import') === '1' && <ImportDialog services={allServices} onClose={() => update({ import: null })} />}
      {canCreate && params.get('new') === '1' && (
        <AssetDrawer key="new" asset={null} mode="new" services={allServices} area={area} onClose={() => update({ new: null })} />
      )}
      {/* Keyed by id only: a background read must not reset what is being typed (the drawer keeps its version). */}
      {selected && (
        <AssetDrawer key={selected.id} asset={selected} mode="view" services={allServices}
          risks={riskData} area={area}
          onClose={() => update({ asset: null })} />
      )}
    </>
  )
}

export const ClientAssetsPage = () => <AssetsPage area="client" />
export const ConsultantAssetsPage = () => <AssetsPage area="consultant" />
