import { errorMessage, formatDateTime, useApiQuery, useHost, useUserNames } from '@alinha/plugin-sdk'
import { Avatar, SkeletonRows, initialsOf } from '@alinha/ui'

/** One entry of `GET /audit/events` (`AuditEntry` in the contract), the fields a history shows. */
export interface AuditEvent {
  id: string
  actor: string
  action: string
  details: Record<string, unknown>
  occurredAt: string
}

/** Entries shown in a record's history: one page, newest first. */
export const HISTORY_PAGE_SIZE = 50

/** The core permission that reads the audit trail: consultant and Designated Officer, never the analyst. */
export const useCanReadHistory = () => useHost().can('audit', 'read')

/** `a`, `a e b`, `a, b e c`. */
export const joinList = (items: string[]) => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`)

interface EntityHistoryProps {
  /** The audit trail's `entityType` (`risk`, `asset`). */
  entityType: string
  entityId: string
  /** Query key prefix of the record, so its history is refetched with it. */
  queryKey: readonly unknown[]
  /** Accessible name of the list ("Histórico do risco"). */
  label: string
  /** One entry in plain words, after the person's name ("alterou o tratamento"). */
  describe: (event: AuditEvent) => string
}

/**
 * A record's change history from the audit trail (`GET /audit/events`, `audit:read`), newest first. The trail keeps
 * only subjects: names come from `useUserNames`, so the page never shows an id. Render it only when
 * `useCanReadHistory()` is true.
 */
export function EntityHistory({ entityType, entityId, queryKey, label, describe }: EntityHistoryProps) {
  const history = useApiQuery<{ items: AuditEvent[] }>([...queryKey, 'history', entityId],
    `/audit/events?entityType=${encodeURIComponent(entityType)}&entityId=${encodeURIComponent(entityId)}&pageSize=${HISTORY_PAGE_SIZE}`)
  const { nameOf } = useUserNames(history.data?.items.map((e) => e.actor) ?? [])
  if (history.isPending) return <SkeletonRows rows={3} label="A carregar o histórico…" />
  if (history.isError) return <p role="alert" className="text-[0.875rem] text-danger">{errorMessage(history.error)}</p>
  if (history.data.items.length === 0) return <p className="text-[0.875rem] text-ink-soft">Ainda não há alterações registadas.</p>
  return (
    <ol className="flex flex-col gap-4" aria-label={label}>
      {history.data.items.map((e) => {
        const who = nameOf(e.actor)
        return (
          <li key={e.id} className="flex items-start gap-3">
            <Avatar initials={initialsOf(who)} size={36} />
            <div className="min-w-0">
              <p className="text-[0.9375rem] text-ink"><span className="font-bold">{who}</span> {describe(e)}</p>
              <p className="text-[0.8125rem] text-muted">{formatDateTime(e.occurredAt)}</p>
            </div>
          </li>
        )
      })}
    </ol>
  )
}
