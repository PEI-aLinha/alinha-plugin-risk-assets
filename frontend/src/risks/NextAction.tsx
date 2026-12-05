import { ArrowRight } from 'lucide-react'
import type { Risk } from './types'

const highRisks = (n: number) => (n === 1 ? '1 risco alto' : `${n} riscos altos`)

/**
 * The consultant's next step on the register (prototype "NextAction"): high risks with no treatment decided yet, then
 * high risks to mitigate with no roadmap action linked (saved before linking existed). The only filled surface on the
 * page, so it leads the eye. Shows nothing when every high risk has a treatment and its actions.
 */
export function NextAction({ risks, onOpen }: { risks: Risk[]; onOpen: (risk: Risk) => void }) {
  const high = risks.filter((r) => r.level === 'high')
  const undecided = high.filter((r) => !r.treatment)
  const unlinked = high.filter((r) => r.treatment === 'mitigate' && r.actionIds.length === 0)
  const todo = undecided.length ? undecided : unlinked
  const [first] = todo
  if (!first) return null
  const title = undecided.length
    ? `Decida o tratamento de ${highRisks(undecided.length)}`
    : `Ligue ações do roadmap a ${highRisks(unlinked.length)}`
  return (
    <section aria-label="Próxima ação" className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-[16px] bg-brand px-6 py-5 text-white">
      <div className="min-w-0 flex-1">
        <p className="text-[0.8125rem] font-bold opacity-85">Próxima ação</p>
        <h2 className="mt-1 text-[1.125rem] font-extrabold">{title}</h2>
        <p className="mt-0.5 max-w-[640px] text-[0.9375rem] opacity-90">
          Comece por "{first.threat}". Ao mitigar, ligue ações do roadmap: sobem de prioridade.
        </p>
      </div>
      <button type="button" onClick={() => onOpen(first)}
        className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-[10px] bg-paper px-4 py-2.5 text-[0.9375rem] font-bold text-brand hover:bg-signal-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paper max-md:w-full">
        Abrir risco
        <ArrowRight className="size-4" aria-hidden />
      </button>
    </section>
  )
}
