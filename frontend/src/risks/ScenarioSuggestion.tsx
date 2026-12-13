import type { ReactNode } from 'react'
import { errorMessage, formatDateTime, isAiUnavailable } from '@alinha/plugin-sdk'
import { AIBadge, AiUnavailableNotice, Button } from '@alinha/ui'
import { DESCRIPTION_MAX, type RiskForm } from './riskForm'
import { useRiskScenarioDraft } from './queries'
import { euros, type RiskScenarioDraft } from './types'

/** Same limit as the server's `PROPOSED_ACTION_MAX`: a longer proposal is cut, never refused at save time. */
const PROPOSED_ACTION_MAX = 1000

/**
 * What "Usar estas sugestões" puts in the form: the scenario as the description, the impact range as the exposure
 * estimate, the cost as the mitigation's expected cost, and the mitigation as one more new roadmap action. Nothing
 * is saved: the form's own checks and the person's "Guardar" decide. A mitigation already in the list is not added twice.
 */
export function formPatchOf(draft: RiskScenarioDraft, form: Pick<RiskForm, 'proposedActions'>): Partial<RiskForm> {
  const mitigation = draft.mitigation.slice(0, PROPOSED_ACTION_MAX)
  return {
    description: draft.scenario.slice(0, DESCRIPTION_MAX),
    exposureMinEur: String(draft.impactMinEur),
    exposureMaxEur: String(draft.impactMaxEur),
    mitigationCostEur: String(draft.mitigationCostEur),
    proposedActions: form.proposedActions.includes(mitigation) ? form.proposedActions : [...form.proposedActions, mitigation],
  }
}

/**
 * "Sugerir cenário com IA" (ADR 0011, issue #420): an on-demand proposal for the risk being edited, built from the
 * risk's saved data. It is an AI draft, labelled as such, with the model and the version of the request that made it.
 * Humans decide: "Usar estas sugestões" only fills the form, and the consultant reviews and saves. The AI never blocks
 * the form (#35): when it is unavailable the person sees a notice and carries on.
 */
export function ScenarioSuggestion({ riskId, form, dirty, onUse }: {
  riskId: string
  form: Pick<RiskForm, 'proposedActions'>
  /** The form has unsaved edits, which the proposal does not see. */
  dirty: boolean
  onUse: (patch: Partial<RiskForm>) => void
}) {
  const ask = useRiskScenarioDraft(riskId)
  const draft = ask.data

  return (
    <section aria-label="Sugestão de cenário com IA" className="flex flex-col gap-3 rounded-[10px] border border-line bg-paper-soft p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-[0.9375rem] font-bold text-ink">Sugestão de cenário</h3>
        <AIBadge kind="proposal" />
      </div>
      {!draft && (
        <p className="text-sm text-ink-soft">
          A IA propõe um cenário, um intervalo de prejuízo e uma medida com o custo estimado, a partir dos dados guardados deste risco.
          É só um ponto de partida: só entra no formulário o que escolher, e só fica guardado quando clicar em guardar.
        </p>
      )}
      {ask.isPending && <p role="status" className="text-sm">A pedir a sugestão à IA… pode demorar um pouco.</p>}
      {ask.isError && (isAiUnavailable(ask.error)
        ? <AiUnavailableNotice onRetry={() => ask.mutate()} />
        : <p role="alert" className="text-sm font-semibold text-danger">{errorMessage(ask.error)}</p>)}
      {draft && (
        <Proposal draft={draft} dirty={dirty} busy={ask.isPending}
          onUse={() => { onUse(formPatchOf(draft, form)); ask.reset() }} onDiscard={() => ask.reset()} />
      )}
      {!draft && !ask.isPending && !ask.isError && (
        <div><Button variant="secondary" size="sm" onClick={() => ask.mutate()}>Sugerir cenário com IA</Button></div>
      )}
    </section>
  )
}

function Proposal({ draft, dirty, busy, onUse, onDiscard }: {
  draft: RiskScenarioDraft
  dirty: boolean
  busy: boolean
  onUse: () => void
  onDiscard: () => void
}) {
  return (
    <div className="flex flex-col gap-3">
      <dl className="flex flex-col gap-3 text-sm">
        <Item term="Cenário">{draft.scenario}</Item>
        <Item term="Prejuízo estimado">entre {euros(draft.impactMinEur)} e {euros(draft.impactMaxEur)}</Item>
        <Item term="Medida sugerida">{draft.mitigation}</Item>
        <Item term="Custo estimado da medida">{euros(draft.mitigationCostEur)}</Item>
      </dl>
      <p className="text-[0.8125rem] text-ink-soft">
        Os valores são estimativas da IA, não medições: confirme-os antes de guardar.
        {draft.basedOn.length > 0 && ` Feita com base em: ${draft.basedOn.join('; ')}.`}
        {dirty && ' Não vê as alterações que ainda não guardou.'}
      </p>
      <p className="text-[0.75rem] text-muted">
        {`Modelo ${draft.model} · versão do pedido ${draft.promptVersion} · ${formatDateTime(draft.generatedAt)}`}
      </p>
      <p className="text-[0.8125rem] text-ink-soft">
        «Usar estas sugestões» substitui a descrição, a exposição estimada e o custo previsto, e junta a medida às ações novas.
        A medida só é guardada com o tratamento «Mitigar».
      </p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={onUse} disabled={busy}>Usar estas sugestões</Button>
        <Button variant="secondary" size="sm" onClick={onDiscard} disabled={busy}>Descartar</Button>
      </div>
    </div>
  )
}

function Item({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="font-semibold text-ink-soft">{term}</dt>
      <dd className="text-ink">{children}</dd>
    </div>
  )
}
