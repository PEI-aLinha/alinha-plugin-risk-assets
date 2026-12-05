import { Button, Card, RiskBadge, RiskMatrix, type Level, type MatrixCell } from '@alinha/ui'
import type { Risk, RiskMatrixConfig } from './types'

const LEVELS: Level[] = ['high', 'medium', 'low']

interface MatrixCardProps {
  matrix: RiskMatrixConfig
  risks: Risk[]
  selected: MatrixCell | null
  onSelect: (cell: MatrixCell | null) => void
}

/** The heat map, with how many risks each level has (the server's levels). A cell filters the table. */
export function MatrixCard({ matrix, risks, selected, onSelect }: MatrixCardProps) {
  const count = (likelihood: number, impact: number) => risks.filter((r) => r.likelihood === likelihood && r.impact === impact).length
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
              <span className="font-bold text-ink">{risks.filter((r) => r.level === level).length}</span>
            </li>
          ))}
        </ul>
      </div>
      <p className="text-[0.9375rem] text-ink-soft">
        Cada quadrado conta os riscos com essa probabilidade (linhas) e esse impacto (colunas). Quanto mais acima e à
        direita, mais grave. Clique num quadrado para filtrar a lista.
      </p>
      <RiskMatrix likelihood={matrix.likelihood} impact={matrix.impact} bands={matrix.bands} count={count}
        selected={selected} onSelect={onSelect} />
      {selected && (
        <Button variant="link" size="sm" className="self-start" onClick={() => onSelect(null)}>Mostrar todos</Button>
      )}
    </Card>
  )
}
