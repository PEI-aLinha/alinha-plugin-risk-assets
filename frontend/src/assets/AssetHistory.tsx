import { errorMessage, formatDateTime, useApiQuery, useHost } from '@alinha/plugin-sdk'
import { Avatar, SkeletonRows, initialsOf } from '@alinha/ui'
import { ASSET_KEYS } from './types'

interface AuditEvent {
  id: string
  actor: string
  action: string
  details: Record<string, unknown>
  occurredAt: string
}

const FIELD_LABEL: Record<string, string> = {
  name: 'o nome', type: 'o tipo', description: 'a descrição', owner: 'o responsável', criticality: 'a criticidade',
  serviceIds: 'os serviços críticos',
}

const list = (items: string[]) => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`)

/** One audit entry in plain words. The trail holds field names only, never the values (docs/audit.md). */
export function describe(event: Pick<AuditEvent, 'action' | 'details'>): string {
  if (event.action === 'asset.created') return 'registou o ativo'
  if (event.action === 'asset.updated') {
    const changed = Array.isArray(event.details.changed) ? event.details.changed.map((f) => FIELD_LABEL[String(f)] ?? String(f)) : []
    return changed.length ? `alterou ${list(changed)}` : 'alterou o ativo'
  }
  return event.action
}

/**
 * The asset's history from the audit trail (`GET /audit/events`, `audit:read`), newest first. The trail keeps no
 * names (#75): an entry shows the reader's own name when it is theirs, and "Outra pessoa da organização" otherwise.
 */
export function AssetHistory({ assetId }: { assetId: string }) {
  const { user } = useHost()
  const history = useApiQuery<{ items: AuditEvent[] }>([...ASSET_KEYS.assets, 'history', assetId],
    `/audit/events?entityType=asset&entityId=${encodeURIComponent(assetId)}&pageSize=50`)
  if (history.isPending) return <SkeletonRows rows={3} label="A carregar o histórico…" />
  if (history.isError) return <p role="alert" className="text-[0.875rem] text-danger">{errorMessage(history.error)}</p>
  if (history.data.items.length === 0) return <p className="text-[0.875rem] text-ink-soft">Ainda não há alterações registadas.</p>
  return (
    <ol className="flex flex-col gap-4" aria-label="Histórico do ativo">
      {history.data.items.map((e) => {
        const mine = e.actor === user?.id
        return (
          <li key={e.id} className="flex items-start gap-3">
            <Avatar initials={mine && user ? initialsOf(user.name) : '?'} size={36} />
            <div className="min-w-0">
              <p className="text-[0.9375rem] text-ink"><span className="font-bold">{mine && user ? user.name : 'Outra pessoa da organização'}</span> {describe(e)}</p>
              <p className="text-[0.8125rem] text-muted">{formatDateTime(e.occurredAt)}</p>
            </div>
          </li>
        )
      })}
    </ol>
  )
}
