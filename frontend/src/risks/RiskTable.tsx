import type { ReactNode } from 'react'
import { Avatar, DataTable, RiskBadge, initialsOf, type ColumnDef } from '@alinha/ui'
import { clientTitle, TREATMENT_LABEL, type Risk } from './types'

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

function Person({ name }: { name: string | null }) {
  if (!name) return <span className="text-muted">—</span>
  return (
    <span className="flex items-center gap-2">
      <Avatar initials={initialsOf(name)} size={28} />
      <span className="truncate">{name}</span>
    </span>
  )
}

/** The register in the server's order (highest score first): no column re-sorts it, so the list reads top-down. */
export function RiskTable({ risks, names, highlightId, onOpen, forClient = false, empty }: RiskTableProps) {
  const title = (r: Risk) => (forClient ? clientTitle(r) : r.threat)
  const riskCell = (r: Risk) => (
    <div className="min-w-0">
      <p className="font-bold text-ink">{title(r)}</p>
      <p className="text-[0.8125rem] text-ink-soft">{names.asset(r)}</p>
    </div>
  )
  const level: ColumnDef<Risk> = {
    id: 'level', header: 'Nível', enableSorting: false, meta: { width: 120 },
    cell: ({ row }) => <RiskBadge level={row.original.level} />,
  }
  const columns: ColumnDef<Risk>[] = forClient
    ? [
        level,
        { id: 'risk', header: 'O que pode acontecer', enableSorting: false, cell: ({ row }) => riskCell(row.original) },
        { id: 'treatment', header: 'O que está a ser feito', enableSorting: false, meta: { width: 220 }, cell: ({ row }) => treatment(row.original) },
      ]
    : [
        level,
        { id: 'risk', header: 'Risco', enableSorting: false, cell: ({ row }) => riskCell(row.original) },
        { id: 'treatment', header: 'Tratamento', enableSorting: false, meta: { width: 140 }, cell: ({ row }) => treatment(row.original) },
        {
          id: 'owner', header: 'Responsável pelo risco', enableSorting: false, meta: { width: 220 },
          cell: ({ row }) => <Person name={names.owner(row.original)} />,
        },
      ]
  return (
    <DataTable data={risks} columns={columns} getRowId={(r) => r.id} onRowClick={onOpen}
      rowLabel={(r) => `Abrir risco ${title(r)}`} caption="Riscos registados, do mais grave para o menos grave"
      highlightId={highlightId} empty={empty}
      renderCard={(r) => (
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-bold text-ink">{title(r)}</p>
            <p className="text-[0.8125rem] text-ink-soft">{names.asset(r)}</p>
            <p className="mt-1 text-[0.8125rem] text-ink-soft">{r.treatment ? TREATMENT_LABEL[r.treatment] : 'Por decidir'}</p>
          </div>
          <RiskBadge level={r.level} />
        </div>
      )} />
  )
}
