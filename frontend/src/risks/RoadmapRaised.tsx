import { useState } from 'react'
import { ArrowUp } from 'lucide-react'
import { Button, Modal } from '@alinha/ui'
import { useRoadmap } from './queries'
import type { Risk, RoadmapAction } from './types'

/** The linked actions of [risk] that the risk moved up the roadmap. */
export function raisedActions(risk: Risk, actions: RoadmapAction[]): RoadmapAction[] {
  return actions.filter((a) => risk.actionIds.includes(a.id) && a.rank < a.baseRank)
}

/**
 * After a high risk is saved with roadmap actions to mitigate it: says that those actions moved up, and shows where
 * each was and is now ("Ver antes e depois"). The ranks come from the assessment plugin, recomputed after the save.
 */
export function RoadmapRaised({ risk, onDismiss }: { risk: Risk; onDismiss: () => void }) {
  const roadmap = useRoadmap()
  const [open, setOpen] = useState(false)
  if (risk.level !== 'high' || risk.treatment !== 'mitigate') return null
  const linked = (roadmap.data?.actions ?? []).filter((a) => risk.actionIds.includes(a.id))
  if (raisedActions(risk, linked).length === 0) return null
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[12px] border border-line-soft bg-signal-soft px-4 py-3">
      <ArrowUp className="size-4 shrink-0 text-ink" aria-hidden />
      <p className="min-w-0 flex-1 text-[0.9375rem] text-ink">
        As ações ligadas ao risco "{risk.threat}" subiram no roadmap.
      </p>
      <Button variant="link" size="sm" onClick={() => setOpen(true)}>Ver antes e depois</Button>
      <Button variant="ghost" size="sm" onClick={onDismiss}>Fechar</Button>
      <Modal open={open} onOpenChange={setOpen} title="Antes e depois no roadmap"
        description={`Ações ligadas ao risco "${risk.threat}". A ordem é calculada por regra: um risco mais alto vem primeiro.`}
        footer={<Button variant="secondary" onClick={() => setOpen(false)}>Fechar</Button>}>
        <ul className="grid gap-2">
          {linked.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-3 rounded-[10px] border border-line-soft px-3.5 py-2.5">
              <span className="min-w-0 text-[0.9375rem] font-semibold text-ink">{a.title}</span>
              <span className="shrink-0 text-[0.875rem] text-ink-soft"
                aria-label={a.rank < a.baseRank ? `Subiu ${a.baseRank - a.rank} posições: era a ${a.baseRank}.ª, agora é a ${a.rank}.ª` : `Mantém a ${a.rank}.ª posição`}>
                {a.rank < a.baseRank && <s className="mr-1.5">era #{a.baseRank}</s>}
                <strong className="text-ink">#{a.rank}</strong>
              </span>
            </li>
          ))}
        </ul>
      </Modal>
    </div>
  )
}
