import { EntityHistory, joinList, type AuditEvent } from '../history/EntityHistory'
import { KEYS, LEVEL_LABEL } from './types'

const FIELD_LABEL: Record<string, string> = {
  assetId: 'o ativo', threat: 'a ameaça', vulnerability: 'a fragilidade', likelihood: 'a probabilidade',
  impact: 'o impacto', treatment: 'o tratamento', ownerId: 'o responsável',
  acceptanceJustification: 'a justificação da aceitação', plainLanguage: 'a frase para a empresa',
}

const level = (v: unknown) => (typeof v === 'string' && v in LEVEL_LABEL ? LEVEL_LABEL[v as keyof typeof LEVEL_LABEL] : null)

/** One audit entry in plain words. The trail holds field names and levels only, never the values (docs/audit.md). */
export function describe(event: Pick<AuditEvent, 'action' | 'details'>): string {
  if (event.action === 'risk.registered') {
    const l = level(event.details.level)
    return l ? `registou o risco, com nível ${l}` : 'registou o risco'
  }
  if (event.action === 'risk.updated') {
    const changed = Array.isArray(event.details.changed) ? event.details.changed.map((f) => FIELD_LABEL[String(f)] ?? String(f)) : []
    const before = level(event.details.levelBefore)
    const after = level(event.details.level)
    const what = changed.length ? `alterou ${joinList(changed)}` : 'alterou o risco'
    return before && after ? `${what}; o nível passou de ${before} para ${after}` : what
  }
  return event.action
}

/**
 * The risk's change history (`audit:read`): the consultant, and the Designated Officer once the register is visible
 * to them (the page opens a risk only from the list the server returned).
 */
export function RiskHistory({ riskId }: { riskId: string }) {
  return <EntityHistory entityType="risk" entityId={riskId} queryKey={KEYS.risks} label="Histórico do risco" describe={describe} />
}
