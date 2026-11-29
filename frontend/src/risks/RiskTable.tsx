import type { ReactNode } from 'react'
import { DataTable, RiskBadge, type ColumnDef } from '@alinha/ui'
import { TREATMENT_LABEL, type Risk } from './types'

export interface RiskNames {
  asset: (risk: Risk) => string
  owner: (risk: Risk) => string | null
}

interface RiskTableProps {
  risks: Risk[]
  names: RiskNames
  highlightId: string | null
  onOpen: (risk: Risk) => void
  empty?: ReactNode
}

/** The register in the server's order (highest score first): no column re-sorts it, so the list reads top-down. */
export function RiskTable({ risks, names, highlightId, onOpen, empty }: RiskTableProps) {
  const columns: ColumnDef<Risk>[] = [
    {
      id: 'level', header: 'Nível', enableSorting: false, meta: { width: 120 },
      cell: ({ row }) => <RiskBadge level={row.original.level} />,
    },
    {
      id: 'risk', header: 'Risco', enableSorting: false,
      cell: ({ row }) => (
        <div className="min-w-0">
          <p className="font-bold text-ink">{row.original.threat}</p>
          <p className="text-[0.8125rem] text-ink-soft">{names.asset(row.original)}</p>
        </div>
      ),
    },
    {
      id: 'treatment', header: 'Tratamento', enableSorting: false, meta: { width: 140 },
      cell: ({ row }) => (row.original.treatment ? TREATMENT_LABEL[row.original.treatment] : <span className="text-muted">Por decidir</span>),
    },
    {
      id: 'owner', header: 'Responsável pelo risco', enableSorting: false, meta: { width: 200 },
      cell: ({ row }) => names.owner(row.original) ?? <span className="text-muted">—</span>,
    },
  ]
  return (
    <DataTable data={risks} columns={columns} getRowId={(r) => r.id} onRowClick={onOpen}
      rowLabel={(r) => `Abrir risco ${r.threat}`} caption="Riscos registados, do mais grave para o menos grave"
      highlightId={highlightId} empty={empty}
      renderCard={(r) => (
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-bold text-ink">{r.threat}</p>
            <p className="text-[0.8125rem] text-ink-soft">{names.asset(r)}</p>
            <p className="mt-1 text-[0.8125rem] text-ink-soft">{r.treatment ? TREATMENT_LABEL[r.treatment] : 'Por decidir'}</p>
          </div>
          <RiskBadge level={r.level} />
        </div>
      )} />
  )
}
