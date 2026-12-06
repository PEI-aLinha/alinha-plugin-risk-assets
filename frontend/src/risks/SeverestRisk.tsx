import { Button, Card, RiskBadge } from '@alinha/ui'
import { clientTitle, type Risk } from './types'

/**
 * The most severe risk, first thing on the page (usability task 14: "identify the most severe risk"). The register
 * comes highest score first, so it is the first one; others with the same score are mentioned, not hidden.
 */
export function SeverestRisk({ risks, assetName, onOpen, forClient = false }: {
  risks: Risk[]
  assetName: string
  onOpen: (risk: Risk) => void
  forClient?: boolean
}) {
  const [top] = risks
  if (!top) return null
  const ties = risks.filter((r) => r.score === top.score).length - 1
  return (
    <Card className="flex flex-wrap items-center justify-between gap-4 border-l-4 border-l-risk-high-ink p-5" aria-labelledby="severest-risk">
      <div className="flex min-w-0 flex-col gap-1.5">
        <h2 id="severest-risk" className="text-[0.8125rem] font-semibold text-ink-soft">Risco mais grave</h2>
        <div className="flex flex-wrap items-center gap-2.5">
          <RiskBadge level={top.level} size="lg" />
          <p className="text-[1.125rem] font-bold text-ink">{forClient ? clientTitle(top) : top.threat}</p>
        </div>
        <p className="text-[0.9375rem] text-ink-soft">{assetName}</p>
        {ties > 0 && (
          <p className="text-[0.8125rem] text-ink-soft">
            {ties === 1 ? 'Há mais 1 risco com a mesma gravidade.' : `Há mais ${ties} riscos com a mesma gravidade.`}
          </p>
        )}
      </div>
      <Button variant="secondary" onClick={() => onOpen(top)}>Abrir risco</Button>
    </Card>
  )
}
