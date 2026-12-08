import { useState } from 'react'
import { Button, Card, RiskBadge, RiskMatrix, Segmented, type Level, type MatrixCell } from '@alinha/ui'
import type { Risk, RiskMatrixConfig } from './types'

const LEVELS: Level[] = ['high', 'medium', 'low']

interface MatrixCardProps {
  matrix: RiskMatrixConfig
  risks: Risk[]
  selected: MatrixCell | null
  onSelect: (cell: MatrixCell | null) => void
}

/** The heat map, with how many risks each level has (the server's levels). A cell filters the table. */
type View = 'current' | 'residual'

/** Where a risk sits: now, or after the actions (its residual risk; a risk without one stays where it is). */
const position = (r: Risk, view: View) =>
  view === 'residual' && r.residualLikelihood != null && r.residualImpact != null
    ? { likelihood: r.residualLikelihood, impact: r.residualImpact, level: r.residualLevel ?? r.level }
    : { likelihood: r.likelihood, impact: r.impact, level: r.level }

export function MatrixCard({ matrix, risks, selected, onSelect }: MatrixCardProps) {
  const [view, setView] = useState<View>('current')
  const placed = risks.map((r) => position(r, view))
  const count = (likelihood: number, impact: number) => placed.filter((p) => p.likelihood === likelihood && p.impact === impact).length
  // The table filter reads the current position: in the residual view a cell does not filter.
  const residual = view === 'residual'
  return (
    <Card className="flex flex-col gap-4 p-5" aria-labelledby="risk-matrix-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="risk-matrix-title" className="text-[1.125rem] font-bold text-ink">
          Matriz de risco <span className="text-[0.8125rem] font-semibold text-muted">{matrix.likelihood.length}×{matrix.impact.length}</span>
        </h2>
        <ul className="flex flex-wrap items-center gap-3" aria-label="Riscos por nível">
          {LEVELS.map((level) => (
            <li key={level} className="flex items-center gap-1.5">
              <RiskBadge level={level} />
              <span className="font-bold text-ink">{placed.filter((p) => p.level === level).length}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Segmented<View> ariaLabel="Mostrar risco" value={view}
          onChange={(v) => { setView(v); if (v === 'residual') onSelect(null) }}
          options={[{ value: 'current', label: 'Risco atual' }, { value: 'residual', label: 'Depois das ações' }]} />
        <span className="text-[0.8125rem] text-muted">
          {residual
            ? 'Mostra o risco residual previsto. Riscos sem previsão ficam na posição atual.'
            : 'Mostra o risco hoje, antes das ações.'}
        </span>
      </div>
      <p className="text-[0.9375rem] text-ink-soft">
        Cada quadrado conta os riscos com essa probabilidade (linhas) e esse impacto (colunas). Quanto mais acima e à
        direita, mais grave.{residual ? '' : ' Clique num quadrado para filtrar a lista.'}
      </p>
      <RiskMatrix likelihood={matrix.likelihood} impact={matrix.impact} bands={matrix.bands} count={count}
        selected={residual ? null : selected} onSelect={residual ? () => undefined : onSelect} />
      {selected && (
        <Button variant="link" size="sm" className="self-start" onClick={() => onSelect(null)}>Mostrar todos</Button>
      )}
    </Card>
  )
}
