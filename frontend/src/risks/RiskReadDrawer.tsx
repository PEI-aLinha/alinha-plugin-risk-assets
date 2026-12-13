import type { ReactNode } from 'react'
import { Button, Drawer, Note, RiskBadge, Tabs } from '@alinha/ui'
import { useCanReadHistory } from '../history/EntityHistory'
import { useRoadmap } from './queries'
import { RiskHistory } from './RiskHistory'
import { LEVEL_LABEL, STATUS_LABEL, exposureRange, mitigationPlan, TREATMENT_LABEL, clientTitle, shortDate, type Risk, type RiskMatrixConfig, type RoadmapAction } from './types'

interface RiskReadDrawerProps {
  risk: Risk
  matrix?: RiskMatrixConfig
  assetName: string
  ownerName: string | null
  onClose: () => void
}

/**
 * A risk for the Designated Officer: read only, in plain language, with its change history when the person has
 * `audit:read` (prototype "RiskReadDrawer"). The page opens it only for a risk of the list the server returned, so the
 * history is never shown before the register is visible to the client.
 */
export function RiskReadDrawer({ risk, matrix, assetName, ownerName, onClose }: RiskReadDrawerProps) {
  const label = (steps: RiskMatrixConfig['likelihood'] | undefined, v: number) => steps?.find((s) => s.value === v)?.label ?? String(v)
  const canReadHistory = useCanReadHistory()
  const details = (
    <>
      <dl className="flex flex-col gap-4">
        {risk.plainLanguage && <Item term="Nome técnico">{risk.threat}</Item>}
        {risk.vulnerability && <Item term="Fragilidade">{risk.vulnerability}</Item>}
        <Item term="Probabilidade">{label(matrix?.likelihood, risk.likelihood)}</Item>
        <Item term="Impacto">{label(matrix?.impact, risk.impact)}</Item>
        <Item term={`Porque é ${LEVEL_LABEL[risk.level]}`}>
          {`${label(matrix?.likelihood, risk.likelihood)} × ${label(matrix?.impact, risk.impact)} = ${risk.score} (probabilidade × impacto)`}
        </Item>
        {exposureRange(risk) && (
          <Item term="Exposição estimada">{exposureRange(risk)} (estimativa da própria empresa)</Item>
        )}
        {mitigationPlan(risk) && <Item term="Custo e prazo do tratamento">{mitigationPlan(risk)}</Item>}
        <Item term="Estado">{STATUS_LABEL[risk.status]}</Item>
        {risk.status === 'archived' && risk.archivedReason && <Item term="Porque foi arquivado">{risk.archivedReason}</Item>}
        {risk.nextReviewAt && (
          <Item term="Próxima revisão">
            {shortDate(risk.nextReviewAt)}
            {risk.reviewOverdue && <span className="font-bold text-danger"> · Revisão atrasada</span>}
          </Item>
        )}
        {risk.residualLevel && (
          <Item term="Depois das ações">{`Risco ${LEVEL_LABEL[risk.residualLevel]} previsto (${risk.residualScore})`}</Item>
        )}
        <Item term="Tratamento">{risk.treatment ? TREATMENT_LABEL[risk.treatment] : 'Ainda por decidir'}</Item>
        {risk.acceptanceJustification && <Item term="Porque foi aceite">{risk.acceptanceJustification}</Item>}
        <Item term="Responsável pelo risco">{ownerName ?? '—'}</Item>
      </dl>
      <LinkedActions risk={risk} />
      <Note className="mt-6">Registado pela sua consultora. O nível é calculado por regra e não por IA.</Note>
    </>
  )
  return (
    <Drawer open onOpenChange={(o) => !o && onClose()} width={560} eyebrow={assetName} title={clientTitle(risk)}
      chip={<RiskBadge level={risk.level} prefix="Risco " />}
      footer={<Button variant="secondary" onClick={onClose}>Fechar</Button>}>
      {canReadHistory ? (
        <Tabs defaultValue="risk" tabs={[
          { value: 'risk', label: 'Risco', content: details },
          { value: 'history', label: 'Histórico', content: <RiskHistory riskId={risk.id} /> },
        ]} />
      ) : details}
    </Drawer>
  )
}

/**
 * The roadmap actions that reduce the risk, with their place in the roadmap and their legal basis. Shown only when the
 * roadmap can be read: the Designated Officer reads it once the consultant validates it (assessment#8).
 */
function LinkedActions({ risk }: { risk: Risk }) {
  const roadmap = useRoadmap()
  const linked = (roadmap.data?.actions ?? []).filter((a) => risk.actionIds.includes(a.id))
  if (linked.length === 0) return null
  return (
    <section aria-labelledby="linked-actions" className="mt-6">
      <h3 id="linked-actions" className="text-[0.9375rem] font-bold text-ink">Ações do roadmap que reduzem este risco</h3>
      <ul className="mt-2 grid gap-2">
        {linked.map((a) => <LinkedAction key={a.id} action={a} />)}
      </ul>
    </section>
  )
}

function LinkedAction({ action }: { action: RoadmapAction }) {
  return (
    <li className="rounded-[10px] border border-line-soft px-3.5 py-2.5">
      <p className="text-[0.9375rem] font-semibold text-ink">{action.title}</p>
      <p className="text-[0.8125rem] text-ink-soft">{action.rank}.ª no roadmap</p>
      <details className="mt-1 text-[0.8125rem] text-ink-soft">
        <summary className="cursor-pointer font-semibold">Base legal</summary>
        {action.legalReferences.length ? action.legalReferences.join('; ') : 'Base legal a definir'}
      </details>
    </li>
  )
}

function Item({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-[0.8125rem] font-semibold text-ink-soft">{term}</dt>
      <dd className="mt-0.5 text-[0.9375rem] text-ink">{children}</dd>
    </div>
  )
}
