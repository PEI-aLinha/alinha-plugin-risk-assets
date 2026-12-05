import type { ReactNode } from 'react'
import { Button, Drawer, Note, RiskBadge, Tabs } from '@alinha/ui'
import { useCanReadHistory } from '../history/EntityHistory'
import { RiskHistory } from './RiskHistory'
import { LEVEL_LABEL, TREATMENT_LABEL, clientTitle, type Risk, type RiskMatrixConfig } from './types'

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
        <Item term="Tratamento">{risk.treatment ? TREATMENT_LABEL[risk.treatment] : 'Ainda por decidir'}</Item>
        {risk.acceptanceJustification && <Item term="Porque foi aceite">{risk.acceptanceJustification}</Item>}
        <Item term="Responsável pelo risco">{ownerName ?? '—'}</Item>
      </dl>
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

function Item({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-[0.8125rem] font-semibold text-ink-soft">{term}</dt>
      <dd className="mt-0.5 text-[0.9375rem] text-ink">{children}</dd>
    </div>
  )
}
