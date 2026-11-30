import { ArrowRight } from 'lucide-react'
import type { Risk } from './types'

/**
 * The consultant's next step on the register (prototype "NextAction"): high risks with no treatment decided yet.
 * The only filled surface on the page, so it leads the eye. Shows nothing when every high risk has a treatment.
 */
export function NextAction({ risks, onOpen }: { risks: Risk[]; onOpen: (risk: Risk) => void }) {
  const undecided = risks.filter((r) => r.level === 'high' && !r.treatment)
  const [first] = undecided
  if (!first) return null
  const count = undecided.length === 1 ? '1 risco alto' : `${undecided.length} riscos altos`
  return (
    <section aria-label="Próxima ação" className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-[16px] bg-brand px-6 py-5 text-white">
      <div className="min-w-0 flex-1">
        <p className="text-[0.8125rem] font-bold opacity-85">Próxima ação</p>
        <h2 className="mt-1 text-[1.125rem] font-extrabold">Decida o tratamento de {count}</h2>
        <p className="mt-0.5 max-w-[640px] text-[0.9375rem] opacity-90">
          Comece por "{first.threat}": escolha se o risco é para mitigar, aceitar, evitar ou partilhar.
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
