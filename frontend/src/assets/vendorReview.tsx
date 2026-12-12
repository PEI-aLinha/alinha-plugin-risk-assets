import { shortDate } from '../risks/types'
import type { Asset } from './types'

/** Today as `yyyy-mm-dd` in the browser's time zone, the form the API's dates use. */
export function todayIso(now: Date = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}

/** Whether a vendor's review date has passed; the day itself is not late yet. */
export function isReviewOverdue(asset: Pick<Asset, 'nextReviewOn'>, today: string = todayIso()): boolean {
  return asset.nextReviewOn != null && asset.nextReviewOn < today
}

/** A vendor's next review date, with "Revisão atrasada" once it has passed; nothing for any other asset. */
export function VendorReview({ asset }: { asset: Pick<Asset, 'nextReviewOn'> }) {
  if (!asset.nextReviewOn) return null
  return (
    <span className="block text-xs text-ink-soft">
      Próxima revisão: {shortDate(asset.nextReviewOn)}
      {isReviewOverdue(asset) && <span className="font-bold text-danger"> · Revisão atrasada</span>}
    </span>
  )
}
