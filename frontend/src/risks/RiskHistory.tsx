import { EntityHistory, joinList, type AuditEvent } from '../history/EntityHistory'
import { useRoadmap } from './queries'
import { actionCount } from './RiskTable'
import { KEYS, LEVEL_LABEL, STATUS_LABEL, type RiskStatus } from './types'

const FIELD_LABEL: Record<string, string> = {
  assetId: 'o ativo', threat: 'a ameaça', vulnerability: 'a fragilidade', likelihood: 'a probabilidade',
  impact: 'o impacto', treatment: 'o tratamento', ownerId: 'o responsável',
  acceptanceJustification: 'a justificação da aceitação', plainLanguage: 'a frase para a empresa',
  actions: 'as ações do roadmap', description: 'a descrição', reviewMonths: 'a próxima revisão',
  residual: 'o risco residual',
}

const level = (v: unknown) => (typeof v === 'string' && v in LEVEL_LABEL ? LEVEL_LABEL[v as keyof typeof LEVEL_LABEL] : null)

const ids = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : [])

/** The title of a roadmap action, when the roadmap can be read and still has it. */
export type ActionTitle = (id: string) => string | undefined

/** `2 ações do roadmap: MFA e Cópias`; just the count when a title is unknown (older roadmap, or no access). */
function actionsPhrase(actionIds: string[], titleOf: ActionTitle): string {
  const count = `${actionCount(actionIds.length)} do roadmap`
  const titles = actionIds.map(titleOf)
  return titles.every((t): t is string => !!t) ? `${count}: ${joinList(titles.map((t) => `"${t}"`))}` : count
}

/**
 * One audit entry in plain words. The trail holds field names, levels and action ids only, never the values
 * (docs/audit.md); [titleOf] names the linked roadmap actions from the current roadmap.
 */
export function describe(event: Pick<AuditEvent, 'action' | 'details'>, titleOf: ActionTitle = () => undefined): string {
  if (event.action === 'risk.registered') {
    const l = level(event.details.level)
    const linked = ids(event.details.actionIds)
    const base = l ? `registou o risco, com nível ${l}` : 'registou o risco'
    return linked.length ? `${base}, ligado a ${actionsPhrase(linked, titleOf)}` : base
  }
  if (event.action === 'risk.updated') {
    const fields = Array.isArray(event.details.changed) ? event.details.changed.map(String) : []
    const added = ids(event.details.actionsAdded)
    const removed = ids(event.details.actionsRemoved)
    // The links get their own words when the entry names them; older entries only say "actions".
    const named = added.length + removed.length > 0
    const changed = fields.filter((f) => !(named && f === 'actions')).map((f) => FIELD_LABEL[f] ?? f)
    const parts = [
      changed.length ? `alterou ${joinList(changed)}` : null,
      added.length ? `ligou o risco a ${actionsPhrase(added, titleOf)}` : null,
      removed.length ? `desligou ${actionsPhrase(removed, titleOf)}` : null,
    ].filter((p): p is string => p !== null)
    const what = parts.length ? parts.join('; ') : 'alterou o risco'
    const before = level(event.details.levelBefore)
    const after = level(event.details.level)
    const withLevel = before && after ? `${what}; o nível passou de ${before} para ${after}` : what
    // A new treatment can move the status; the entry then carries `from`/`to` like a status change.
    const to = statusOf(event.details.to)
    return to ? `${withLevel}; o estado passou para ${to.toLowerCase()}` : withLevel
  }
  if (event.action === 'risk.status-changed') {
    const to = statusOf(event.details.to)
    return to ? `mudou o estado para ${to.toLowerCase()}` : 'mudou o estado do risco'
  }
  return event.action
}

const statusOf = (v: unknown) => (typeof v === 'string' && v in STATUS_LABEL ? STATUS_LABEL[v as RiskStatus] : null)

/**
 * The risk's change history (`audit:read`): the consultant, and the Designated Officer once the register is visible
 * to them (the page opens a risk only from the list the server returned).
 */
export function RiskHistory({ riskId }: { riskId: string }) {
  const roadmap = useRoadmap()
  const titleOf: ActionTitle = (id) => roadmap.data?.actions.find((a) => a.id === id)?.title
  return (
    <EntityHistory entityType="risk" entityId={riskId} queryKey={KEYS.risks} label="Histórico do risco"
      describe={(e) => describe(e, titleOf)} />
  )
}
