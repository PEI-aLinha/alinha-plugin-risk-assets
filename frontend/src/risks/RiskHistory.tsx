import { errorMessage, formatDateTime, useApiQuery, useHost } from '@alinha/plugin-sdk'
import { Avatar, SkeletonRows, initialsOf } from '@alinha/ui'
import { useRoadmap } from './queries'
import { actionCount } from './RiskTable'
import { KEYS, LEVEL_LABEL } from './types'

interface AuditEvent {
  id: string
  actor: string
  action: string
  details: Record<string, unknown>
  occurredAt: string
}

const FIELD_LABEL: Record<string, string> = {
  assetId: 'o ativo', threat: 'a ameaça', vulnerability: 'a fragilidade', likelihood: 'a probabilidade',
  impact: 'o impacto', treatment: 'o tratamento', ownerId: 'o responsável',
  acceptanceJustification: 'a justificação da aceitação', plainLanguage: 'a frase para a empresa',
  actions: 'as ações do roadmap',
}

const level = (v: unknown) => (typeof v === 'string' && v in LEVEL_LABEL ? LEVEL_LABEL[v as keyof typeof LEVEL_LABEL] : null)

const list = (items: string[]) => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`)

const ids = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : [])

/** The title of a roadmap action, when the roadmap can be read and still has it. */
export type ActionTitle = (id: string) => string | undefined

/** `2 ações do roadmap: MFA e Cópias`; just the count when a title is unknown (older roadmap, or no access). */
function actionsPhrase(actionIds: string[], titleOf: ActionTitle): string {
  const count = `${actionCount(actionIds.length)} do roadmap`
  const titles = actionIds.map(titleOf)
  return titles.every((t): t is string => !!t) ? `${count}: ${list(titles.map((t) => `"${t}"`))}` : count
}

/**
 * One audit entry in plain words. The trail holds field names, levels and action ids only, never the values
 * (docs/audit.md); [titleOf] names the linked roadmap actions from the current roadmap.
 */
export function describe(event: AuditEvent, titleOf: ActionTitle = () => undefined): string {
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
      changed.length ? `alterou ${list(changed)}` : null,
      added.length ? `ligou o risco a ${actionsPhrase(added, titleOf)}` : null,
      removed.length ? `desligou ${actionsPhrase(removed, titleOf)}` : null,
    ].filter((p): p is string => p !== null)
    const what = parts.length ? parts.join('; ') : 'alterou o risco'
    const before = level(event.details.levelBefore)
    const after = level(event.details.level)
    return before && after ? `${what}; o nível passou de ${before} para ${after}` : what
  }
  return event.action
}

/**
 * The risk's history from the audit trail (`GET /audit/events`), newest first. The trail keeps no names (#75): only
 * consultants change risks, so an entry shows the reader's own name when it is theirs, and "A consultora" otherwise.
 */
export function RiskHistory({ riskId }: { riskId: string }) {
  const { user } = useHost()
  const roadmap = useRoadmap()
  const titleOf: ActionTitle = (id) => roadmap.data?.actions.find((a) => a.id === id)?.title
  const history = useApiQuery<{ items: AuditEvent[] }>([...KEYS.risks, 'history', riskId],
    `/audit/events?entityType=risk&entityId=${encodeURIComponent(riskId)}&pageSize=50`)
  if (history.isPending) return <SkeletonRows rows={3} label="A carregar o histórico…" />
  if (history.isError) return <p role="alert" className="text-[0.8125rem] text-danger">{errorMessage(history.error)}</p>
  if (history.data.items.length === 0) return <p className="text-[0.9375rem] text-ink-soft">Ainda não há alterações registadas.</p>
  return (
    <ol className="flex flex-col gap-4" aria-label="Histórico do risco">
      {history.data.items.map((e) => {
        const who = e.actor === user?.id ? user.name : 'A consultora'
        return (
          <li key={e.id} className="flex items-start gap-3">
            <Avatar initials={e.actor === user?.id ? initialsOf(user.name) : 'C'} size={36} />
            <div className="min-w-0">
              <p className="text-[0.9375rem] text-ink"><span className="font-bold">{who}</span> {describe(e, titleOf)}</p>
              <p className="text-[0.8125rem] text-muted">{formatDateTime(e.occurredAt)}</p>
            </div>
          </li>
        )
      })}
    </ol>
  )
}
