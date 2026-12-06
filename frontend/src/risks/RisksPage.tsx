import { useState } from 'react'
import { Download, ShieldAlert } from 'lucide-react'
import { useSearchParams } from 'react-router'
import { useHost, useUserNames } from '@alinha/plugin-sdk'
import { Button, EmptyState, ErrorState, Note, PageHeader, SkeletonRows, type MatrixCell } from '@alinha/ui'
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
import { useAllAssets, useAllRisks, useRiskMatrix, useRoadmap } from './queries'
import { ROADMAP_PARAM, RoadmapFrameworkContext } from './roadmapFramework'
import { ASSET_REMOVED, WHOLE_ORGANIZATION, type Risk } from './types'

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
  const canEdit = can('risk', 'edit')
  const [params, setParams] = useSearchParams()
  const risks = useAllRisks()
  const matrix = useRiskMatrix()
  const assets = useAllAssets()
  // Owners by name from the core's directory, so a former member keeps a label (risk-assets#26).
  const owners = useUserNames(risks.data?.map((r) => r.ownerId) ?? [])
  const roadmap = useRoadmap()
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
  const shown = selected ? all.filter((r) => r.likelihood === selected.likelihood && r.impact === selected.impact) : all
  const open = all.find((r) => r.id === params.get('risk'))
  const wizard = canEdit && params.get('new') === '1'

  const table = (
    <section aria-labelledby="risk-list" className="flex flex-col gap-3">
      <h2 id="risk-list" className="text-[1.125rem] font-bold text-ink">
        {canEdit ? 'Riscos registados' : 'O que pode correr mal'} · {all.length}
      </h2>
      <RiskTable risks={shown} names={names} highlightId={all[0]?.id ?? null} onOpen={openRisk} forClient={!canEdit}
        empty={<p className="p-6 text-center text-ink-soft">Nenhum risco neste quadrado da matriz.</p>} />
      {selected && <p className="text-[0.8125rem] text-muted">A mostrar {shown.length} de {all.length} riscos (filtro da matriz).</p>}
    </section>
  )
  const heatMap = <MatrixCard matrix={matrix.data} risks={all} selected={selected} onSelect={select} />

  return (
    <>
      {header}
      {!canEdit && <Note className="mb-6">Só de leitura: se algo não estiver certo, fale com a sua consultora.</Note>}
      {canEdit && (
        <RoadmapFrameworkPicker current={roadmap.data?.framework ?? params.get(ROADMAP_PARAM) ?? undefined}
          onChange={(framework) => {
            // The ranks kept for the "moved up" notice belong to the roadmap shown until now.
            setSaved(null)
            update((p) => p.set(ROADMAP_PARAM, framework))
          }} />
      )}
      {canEdit && roadmap.data?.rankingApplied === false && (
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
        <div className="flex flex-col gap-6">
          {canEdit && saved && (
            <RoadmapRaised key={`${saved.risk.id}-${saved.risk.version}`} risk={saved.risk} ranksBefore={saved.ranksBefore}
              onDismiss={() => setSaved(null)} />
          )}
          {canEdit && <NextAction risks={all} onOpen={openRisk} />}
          <SeverestRisk risks={all} assetName={names.asset(all[0])} onOpen={openRisk} forClient={!canEdit} />
          {canEdit ? <>{heatMap}{table}</> : <>{table}{heatMap}</>}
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

function cellOf(params: URLSearchParams): MatrixCell | null {
  const likelihood = Number(params.get('likelihood'))
  const impact = Number(params.get('impact'))
  return Number.isInteger(likelihood) && likelihood > 0 && Number.isInteger(impact) && impact > 0 ? { likelihood, impact } : null
}
