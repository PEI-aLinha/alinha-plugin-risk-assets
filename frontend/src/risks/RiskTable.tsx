import type { ReactNode } from 'react'
import { Avatar, Badge, DataTable, RiskBadge, initialsOf, usePaneMode, type ColumnDef } from '@alinha/ui'
import { clientTitle, exposureRange, mitigationPlan, shortDate, STATUS_LABEL, TREATMENT_LABEL, type Risk } from './types'

export interface RiskNames {
  asset: (risk: Risk) => string
  owner: (risk: Risk) => string | null
}

interface RiskTableProps {
  risks: Risk[]
  names: RiskNames
  highlightId: string | null
  onOpen: (risk: Risk) => void
  /** The Designated Officer's plain-language columns (prototype): what can happen and what is being done. */
  forClient?: boolean
  empty?: ReactNode
}

const treatment = (r: Risk) => (r.treatment ? TREATMENT_LABEL[r.treatment] : <span className="text-muted">Por decidir</span>)

/** `1 ação`, `2 ações`. */
export const actionCount = (n: number) => `${n} ${n === 1 ? 'ação' : 'ações'}`

const linkedActions = (r: Risk) =>
  r.actionIds.length ? <Badge tone="neutral">{actionCount(r.actionIds.length)}</Badge> : <span className="text-xs text-muted">Nenhuma</span>

/** The client's "what is being done": the treatment and, when mitigating, how many roadmap actions reduce it. */
const clientTreatment = (r: Risk) => (
  <span>
    {treatment(r)}
    {r.actionIds.length > 0 && <span className="text-ink-soft"> · {actionCount(r.actionIds.length)} no roadmap</span>}
  </span>
)

/** The status, and when the risk is next reviewed; "Revisão atrasada" once that date has passed. */
export function StatusCell({ risk }: { risk: Risk }) {
  return (
    <div>
      <p className="text-xs text-ink-soft">{STATUS_LABEL[risk.status]}</p>
      {risk.reviewOverdue
        ? <p className="text-xs font-bold text-danger">Revisão atrasada</p>
        : risk.nextReviewAt && risk.status !== 'archived' && <p className="text-xs text-muted">Rever a {shortDate(risk.nextReviewAt)}</p>}
    </div>
  )
}

/** "Exposição estimada: entre 1 000 € e 25 000 €", the company's own estimate; nothing without one. */
function ExposureLine({ risk }: { risk: Risk }) {
  const range = exposureRange(risk)
  const plan = mitigationPlan(risk)
  if (!range && !plan) return null
  return (
    <>
      {range && <p className="text-[0.8125rem] text-ink-soft">Exposição estimada: {range}</p>}
      {plan && <p className="text-[0.8125rem] text-ink-soft">Tratamento: {plan}</p>}
    </>
  )
}

/**
 * One row of the register in the assistant's pane: the same structure for every risk. Title (two lines at most),
 * the asset, one meta line, and the level with the status at the top right.
 */
function PaneRiskRow({ risk, title, asset }: { risk: Risk; title: string; asset: string }) {
  const meta = [
    risk.treatment ? TREATMENT_LABEL[risk.treatment] : 'Por decidir',
    risk.actionIds.length > 0 ? actionCount(risk.actionIds.length) : null,
    risk.mitigationDueOn ? `até ${shortDate(risk.mitigationDueOn)}` : null,
  ].filter((part): part is string => part !== null)
  return (
    <div className="flex items-start justify-between gap-3" data-testid="pane-risk-row">
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 font-bold text-ink">{title}</p>
        <p className="truncate text-[0.8125rem] text-muted">{asset}</p>
        <p className="mt-0.5 text-[0.8125rem] text-ink-soft">{meta.join(' · ')}</p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <RiskBadge level={risk.level} />
        <span className="text-xs text-muted">{STATUS_LABEL[risk.status]}</span>
        {risk.reviewOverdue && <span className="text-xs font-bold text-danger">Revisão atrasada</span>}
      </div>
    </div>
  )
}

function Person({ name }: { name: string | null }) {
  if (!name) return <span className="text-muted">—</span>
  return (
    <span className="flex items-center gap-2">
      <Avatar initials={initialsOf(name)} size={28} />
      <span className="truncate">{name}</span>
    </span>
  )
}

/**
 * The register in the server's order (highest score first), so the list reads top-down. Only "Ações ligadas" can
 * re-sort it, on request.
 */
export function RiskTable({ risks, names, highlightId, onOpen, forClient = false, empty }: RiskTableProps) {
  const inPane = usePaneMode()
  const title = (r: Risk) => (forClient ? clientTitle(r) : r.threat)
  const riskCell = (r: Risk) => (
    <div className="min-w-0">
      <p className="font-bold text-ink">{title(r)}</p>
      <p className="text-[0.8125rem] text-ink-soft">{names.asset(r)}</p>
      <ExposureLine risk={r} />
    </div>
  )
  const level: ColumnDef<Risk> = {
    id: 'level', header: 'Nível', enableSorting: false, meta: { width: 120 },
    cell: ({ row }) => <RiskBadge level={row.original.level} />,
  }
  const status: ColumnDef<Risk> = {
    id: 'status', header: 'Estado', enableSorting: false, meta: { width: 140 },
    cell: ({ row }) => <StatusCell risk={row.original} />,
  }
  const columns: ColumnDef<Risk>[] = forClient
    ? [
        level,
        { id: 'risk', header: 'O que pode acontecer', enableSorting: false, cell: ({ row }) => riskCell(row.original) },
        { id: 'treatment', header: 'O que está a ser feito', enableSorting: false, meta: { width: 260 }, cell: ({ row }) => clientTreatment(row.original) },
        status,
      ]
    : [
        level,
        { id: 'risk', header: 'Risco', enableSorting: false, cell: ({ row }) => riskCell(row.original) },
        { id: 'treatment', header: 'Tratamento', enableSorting: false, meta: { width: 140 }, cell: ({ row }) => treatment(row.original) },
        status,
        {
          // The one column that sorts (prototype): to find the risks that still need actions.
          id: 'actions', header: 'Ações ligadas', accessorFn: (r) => r.actionIds.length, sortDescFirst: true,
          meta: { width: 112 }, cell: ({ row }) => linkedActions(row.original),
        },
        {
          id: 'owner', header: 'Responsável pelo risco', enableSorting: false, meta: { width: 190 },
          cell: ({ row }) => <Person name={names.owner(row.original)} />,
        },
      ]
  return (
    <DataTable data={risks} columns={columns} getRowId={(r) => r.id} onRowClick={onOpen} pageSize={20}
      rowLabel={(r) => `Abrir risco ${title(r)}`} caption="Riscos registados, do mais grave para o menos grave"
      highlightId={highlightId} empty={empty}
      renderCard={(r) => inPane ? <PaneRiskRow risk={r} title={title(r)} asset={names.asset(r)} /> : (
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-bold text-ink">{title(r)}</p>
            <p className="text-[0.8125rem] text-ink-soft">{names.asset(r)}</p>
            <ExposureLine risk={r} />
            <p className="mt-1 text-[0.8125rem] text-ink-soft">
              {r.treatment ? TREATMENT_LABEL[r.treatment] : 'Sem tratamento'}
              {r.actionIds.length > 0 && ` · ${actionCount(r.actionIds.length)}`}
            </p>
            <StatusCell risk={r} />
          </div>
          <RiskBadge level={r.level} />
        </div>
      )} />
  )
}
