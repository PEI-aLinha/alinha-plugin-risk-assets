import { useState } from 'react'
import { Download, ShieldAlert } from 'lucide-react'
import { useSearchParams } from 'react-router'
import { useHost, useUserNames } from '@alinha/plugin-sdk'
import { Button, Checkbox, EmptyState, ErrorState, Note, PageHeader, Segmented, SkeletonRows, usePaneMode, type MatrixCell } from '@alinha/ui'
import { downloadCsv, risksCsv } from './exportRisks'
import { MatrixCard } from './MatrixCard'
import { NextAction } from './NextAction'
import { RiskEditDrawer } from './RiskEditDrawer'
import { RiskReadDrawer } from './RiskReadDrawer'
import { RiskTable, type RiskNames } from './RiskTable'
import { RiskWizard } from './RiskWizard'
import { RoadmapFrameworkPicker } from './RoadmapFrameworkPicker'
import { RoadmapRaised } from './RoadmapRaised'
import { SeverestRisk } from './SeverestRisk'
import { useAllAssets, useAllRisks, useRiskExposureSummary, useRiskMatrix, useRoadmap } from './queries'
import { ROADMAP_PARAM, RoadmapFrameworkContext } from './roadmapFramework'
import { ASSET_REMOVED, STATUS_LABEL, euros, WHOLE_ORGANIZATION, type Risk, type RiskExposureSummary } from './types'
import { PageAi, type AiQuestion } from '../PageAi'
import { IntegrationSuggestions } from '../suggestions/IntegrationSuggestions'

const AI_QUESTIONS: readonly [AiQuestion, ...AiQuestion[]] = [
  { label: 'Explicar os riscos com IA', question: 'Explica-me, em poucas frases e em linguagem simples, quais são os riscos mais graves da minha organização e porque é que importam.' },
  { label: 'Que risco tratar primeiro?', question: 'Dos riscos registados na minha organização, qual devo tratar primeiro e porquê?' },
]

/**
 * The organization's risk register (FR36, US36). The consultant registers and edits risks; the Designated Officer
 * reads them. The order and every risk's level come from the server; the page never computes either.
 *
 * URL state: `?risk=<id>` opens a risk, `?new=1[&asset=<id>]` the new-risk wizard, `?likelihood=&impact=` filters
 * the list by a cell of the heat map, `?roadmap=<framework>` picks the roadmap the register links to (one per
 * framework; the server's default without it).
 */
export function RisksPage() {
  const [params] = useSearchParams()
  return (
    <RoadmapFrameworkContext.Provider value={params.get(ROADMAP_PARAM) ?? undefined}>
      <RiskRegister />
    </RoadmapFrameworkContext.Provider>
  )
}

function RiskRegister() {
  const { can, organization } = useHost()
  const inPane = usePaneMode()
  const canEdit = can('risk', 'edit')
  const [params, setParams] = useSearchParams()
  const showArchived = canEdit && params.get('archived') === '1'
  const statusFilter = statusOf(params)
  const risks = useAllRisks(true, showArchived)
  const matrix = useRiskMatrix()
  const assets = useAllAssets()
  // Owners by name from the core's directory, so a former member keeps a label (risk-assets#26).
  const owners = useUserNames(risks.data?.map((r) => r.ownerId) ?? [])
  const roadmap = useRoadmap()
  const exposure = useRiskExposureSummary(risks.data != null)
  /** The risk just saved and each action's rank before the save, for the "moved up the roadmap" message. */
  const [saved, setSaved] = useState<{ risk: Risk; ranksBefore: Record<string, number> } | null>(null)

  const update = (change: (p: URLSearchParams) => void) =>
    setParams((current) => {
      const next = new URLSearchParams(current)
      change(next)
      return next
    })
  const openRisk = (risk: Risk) => update((p) => p.set('risk', risk.id))
  const closeDrawer = () => update((p) => ['risk', 'new', 'asset'].forEach((k) => p.delete(k)))
  const closeAfterSave = (risk?: Risk) => {
    // The roadmap query still holds the ranks from before the save: its refetch has only just been asked for.
    if (risk) setSaved({ risk, ranksBefore: Object.fromEntries((roadmap.data?.actions ?? []).map((a) => [a.id, a.rank])) })
    closeDrawer()
  }
  const selected = cellOf(params)
  const select = (cell: MatrixCell | null) => update((p) => {
    p.delete('likelihood')
    p.delete('impact')
    if (cell) {
      p.set('likelihood', String(cell.likelihood))
      p.set('impact', String(cell.impact))
    }
  })

  const names: RiskNames = {
    asset: (r) => {
      if (!r.assetId) return WHOLE_ORGANIZATION
      if (!assets.data) return ''
      return assets.data.find((a) => a.id === r.assetId)?.name ?? ASSET_REMOVED
    },
    owner: (r) => (r.ownerId ? owners.nameOf(r.ownerId) : null),
  }

  const header = (
    <PageHeader
      title={canEdit ? 'Registo de riscos' : 'Riscos'}
      subtitle={canEdit
        ? 'Segundo a ISO/IEC 27005. O nível é calculado pelo sistema: probabilidade × impacto.'
        : 'Os riscos que a consultora identificou na sua organização e o que está decidido para cada um.'}
      actions={risks.data && risks.data.length > 0 && matrix.data ? (
        <>
          <Button variant="secondary" icon={<Download className="size-4" aria-hidden />}
            onClick={() => downloadCsv(`registo-de-riscos-${organization?.slug ?? 'organizacao'}.csv`, risksCsv(risks.data ?? [], matrix.data, names, !canEdit, roadmap.data?.actions))}>
            Exportar registo
          </Button>
          {canEdit && <Button onClick={() => update((p) => p.set('new', '1'))}>Novo risco</Button>}
        </>
      ) : undefined}
    />
  )

  if (risks.isPending || matrix.isPending) return <>{header}<SkeletonRows rows={6} label="A carregar os riscos…" /></>
  if (risks.isError || matrix.isError) {
    return (
      <>
        {header}
        <ErrorState error={risks.error ?? matrix.error} onRetry={() => { void risks.refetch(); void matrix.refetch() }} />
      </>
    )
  }

  if (risks.data === null) {
    return (
      <>
        {header}
        <EmptyState icon={<ShieldAlert className="size-5" aria-hidden />} title="Os riscos ainda estão em preparação">
          O registo de riscos fica disponível depois de o consultor validar o roadmap.
        </EmptyState>
      </>
    )
  }
  const all = risks.data
  const active = all.filter((r) => r.status !== 'archived')
  const shown = all
    .filter((r) => !selected || (r.likelihood === selected.likelihood && r.impact === selected.impact))
    .filter((r) => statusFilter === 'all' || r.status === statusFilter)
  const open = all.find((r) => r.id === params.get('risk'))
  const wizard = canEdit && params.get('new') === '1'

  const table = (
    <section aria-labelledby="risk-list" className="flex flex-col gap-3">
      <h2 id="risk-list" className="text-[1.125rem] font-bold text-ink">
        {canEdit ? 'Riscos registados' : 'O que pode correr mal'} · {all.length}
      </h2>
      <div className="flex flex-wrap items-center justify-between gap-3 max-w-full">
        <div className={inPane ? 'min-w-0 max-w-full overflow-x-auto' : undefined}>
        <Segmented<StatusFilter> ariaLabel="Filtrar por estado" value={statusFilter}
          onChange={(v) => update((p) => (v === 'all' ? p.delete('status') : p.set('status', v)))}
          options={STATUS_FILTERS.filter((f) => f.value !== 'archived' || showArchived)} />
        </div>
        {canEdit && !inPane && (
          <Checkbox label="Mostrar riscos arquivados" checked={showArchived}
            onChange={(e) => update((p) => {
              if (e.target.checked) p.set('archived', '1')
              else {
                p.delete('archived')
                if (p.get('status') === 'archived') p.delete('status')
              }
            })} />
        )}
      </div>
      <RiskTable risks={shown} names={names} highlightId={active[0]?.id ?? null} onOpen={openRisk} forClient={!canEdit}
        empty={<p className="p-6 text-center text-ink-soft">Nenhum risco neste quadrado da matriz.</p>} />
      {(selected || statusFilter !== 'all') && (
        <p className="text-[0.8125rem] text-muted pane-hide">A mostrar {shown.length} de {all.length} riscos (filtro).</p>
      )}
    </section>
  )
  const heatMap = <MatrixCard matrix={matrix.data} risks={active} selected={selected} onSelect={select} />

  return (
    <>
      {header}
      {all.length > 0 && <PageAi questions={AI_QUESTIONS} />}
      <IntegrationSuggestions kind="risk" />
      {!canEdit && !inPane && <Note className="mb-6">Só de leitura: se algo não estiver certo, fale com a sua consultora.</Note>}
      {canEdit && !inPane && (
        <RoadmapFrameworkPicker current={roadmap.data?.framework ?? params.get(ROADMAP_PARAM) ?? undefined}
          onChange={(framework) => {
            // The ranks kept for the "moved up" notice belong to the roadmap shown until now.
            setSaved(null)
            update((p) => p.set(ROADMAP_PARAM, framework))
          }} />
      )}
      {canEdit && !inPane && roadmap.data?.rankingApplied === false && (
        <Note className="mb-6">
          Neste momento não foi possível ordenar o roadmap pelos riscos, por isso as ações aparecem pela ordem planeada.
          Atualize a página daqui a pouco.
        </Note>
      )}
      {all.length === 0 ? (
        <EmptyState icon={<ShieldAlert className="size-5" aria-hidden />} title="Ainda não há riscos registados"
          action={canEdit ? <Button onClick={() => update((p) => p.set('new', '1'))}>Registar o primeiro risco</Button> : undefined}>
          {canEdit ? 'Comece pelos ativos de criticidade alta.' : 'A sua consultora ainda não registou riscos da organização.'}
        </EmptyState>
      ) : (
        <div className={inPane ? 'flex flex-col gap-3' : 'flex flex-col gap-6'}>
          {canEdit && !inPane && saved && (
            <RoadmapRaised key={`${saved.risk.id}-${saved.risk.version}`} risk={saved.risk} ranksBefore={saved.ranksBefore}
              onDismiss={() => setSaved(null)} />
          )}
          {exposure.data && <ExposureSummaryLine summary={exposure.data} />}
          {canEdit && !inPane && <NextAction risks={active} onOpen={openRisk} />}
          {active.length > 0 && !inPane && <SeverestRisk risks={active} assetName={names.asset(active[0])} onOpen={openRisk} forClient={!canEdit} />}
          {inPane ? table : canEdit ? <>{heatMap}{table}</> : <>{table}{heatMap}</>}
        </div>
      )}
      {open && canEdit && <RiskEditDrawer key={`${open.id}-${open.version}`} risk={open} matrix={matrix.data} onClose={closeAfterSave} />}
      {open && !canEdit && (
        <RiskReadDrawer risk={open} matrix={matrix.data} assetName={names.asset(open)} ownerName={names.owner(open)} onClose={closeDrawer} />
      )}
      {wizard && <RiskWizard matrix={matrix.data} assetId={params.get('asset')} onClose={closeAfterSave} />}
    </>
  )
}

/** The total of the company's own estimates over the open risks; says so when none has one yet. */
function ExposureSummaryLine({ summary }: { summary: RiskExposureSummary }) {
  const { withEstimate, openRisks, withMitigationCost, mitigationTotalEur } = summary
  if (usePaneMode()) {
    return (
      <p className="text-[0.9375rem] text-ink" data-testid="exposure-summary">
        {withEstimate > 0 && <><span className="font-bold">Exposição estimada: {euros(summary.minTotalEur)}–{euros(summary.maxTotalEur)}</span> · </>}
        {openRisks} {openRisks === 1 ? 'risco' : 'riscos'}
      </p>
    )
  }
  return (
    <p className="text-[0.9375rem] text-ink" data-testid="exposure-summary">
      <span className="font-bold">Exposição estimada total: </span>
      {withEstimate === 0
        ? `ainda sem estimativas, em 0 de ${openRisks} riscos`
        : `entre ${euros(summary.minTotalEur)} e ${euros(summary.maxTotalEur)}, em ${withEstimate} de ${openRisks} riscos com estimativa`}
      <span className="block text-[0.8125rem] text-muted">Soma das estimativas da própria empresa aos riscos por tratar. Não é calculada pelo sistema.</span>
      {withMitigationCost > 0 && (
        <span className="mt-1 block" data-testid="mitigation-summary">
          <span className="font-bold">Custo previsto dos tratamentos: </span>
          {euros(mitigationTotalEur)}, em {withMitigationCost} {withMitigationCost === 1 ? 'risco' : 'riscos'}
        </span>
      )}
    </p>
  )
}

type StatusFilter = 'all' | Risk['status']

const STATUS_FILTERS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'Todos' },
  ...(Object.entries(STATUS_LABEL) as [Risk['status'], string][]).map(([value, label]) => ({ value, label })),
]

function statusOf(params: URLSearchParams): StatusFilter {
  const value = params.get('status')
  return STATUS_FILTERS.find((f) => f.value === value)?.value ?? 'all'
}

function cellOf(params: URLSearchParams): MatrixCell | null {
  const likelihood = Number(params.get('likelihood'))
  const impact = Number(params.get('impact'))
  return Number.isInteger(likelihood) && likelihood > 0 && Number.isInteger(impact) && impact > 0 ? { likelihood, impact } : null
}
