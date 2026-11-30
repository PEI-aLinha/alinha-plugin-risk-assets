import type { ReactNode } from 'react'
import { Button, Drawer, Note, RiskBadge } from '@alinha/ui'
import { LEVEL_LABEL, TREATMENT_LABEL, clientTitle, type Risk, type RiskMatrixConfig } from './types'

interface RiskReadDrawerProps {
  risk: Risk
  matrix?: RiskMatrixConfig
  assetName: string
  ownerName: string | null
  onClose: () => void
}

/** A risk for the Designated Officer: read only, in plain language (prototype "RiskReadDrawer"). */
export function RiskReadDrawer({ risk, matrix, assetName, ownerName, onClose }: RiskReadDrawerProps) {
  const label = (steps: RiskMatrixConfig['likelihood'] | undefined, v: number) => steps?.find((s) => s.value === v)?.label ?? String(v)
  return (
    <Drawer open onOpenChange={(o) => !o && onClose()} width={560} eyebrow={assetName} title={clientTitle(risk)}
      chip={<RiskBadge level={risk.level} prefix="Risco " />}
      footer={<Button variant="secondary" onClick={onClose}>Fechar</Button>}>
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
