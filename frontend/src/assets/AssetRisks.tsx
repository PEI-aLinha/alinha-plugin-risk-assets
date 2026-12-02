import { Link } from 'react-router'
import { CirclePlus } from 'lucide-react'
import { RiskBadge } from '@alinha/ui'
import { TREATMENT_LABEL, clientTitle, type Risk } from '../risks/types'

/** Where the consultant registers a risk on [assetId]: the risks page opens its wizard with the asset chosen. */
export const registerRiskPath = (orgSlug: string, assetId: string) => `/portfolio/${orgSlug}/risks?new=1&asset=${assetId}`

interface Props {
  assetId: string
  risks: Risk[]
  area: 'client' | 'consultant'
  orgSlug: string
  /** The consultant edits risks; the Designated Officer reads them. */
  canRegister: boolean
}

/** The risks registered on one asset (prototype `AssetRisks`), in the register's order, with the server's level. */
export function AssetRisks({ assetId, risks, area, orgSlug, canRegister }: Props) {
  const mine = risks.filter((r) => r.assetId === assetId)
  const consultant = area === 'consultant'
  return (
    <div className="flex flex-col gap-3">
      {mine.length === 0 && <p className="text-[0.8125rem] text-ink-soft">Ainda não há riscos registados sobre este ativo.</p>}
      {mine.map((r) => (
        <Link key={r.id} to={`/${consultant ? 'portfolio' : 'org'}/${orgSlug}/risks?risk=${r.id}`}
          className="block rounded-[12px] border border-line-soft p-4 hover:border-line">
          <span className="flex items-start justify-between gap-3">
            <span className="font-bold">{consultant ? r.threat : clientTitle(r)}</span>
            <RiskBadge level={r.level} />
          </span>
          <span className="mt-2 block text-[0.75rem] text-muted">{r.treatment ? TREATMENT_LABEL[r.treatment] : 'Sem tratamento'}</span>
        </Link>
      ))}
      {consultant && canRegister && (
        <Link to={registerRiskPath(orgSlug, assetId)} className="inline-flex items-center gap-2 self-start text-[0.9375rem] font-bold text-brand hover:underline">
          <CirclePlus className="size-4" aria-hidden />Registar risco sobre este ativo
        </Link>
      )}
    </div>
  )
}
