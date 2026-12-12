import type { AssetType, RoadmapAction } from './types'

/**
 * Catalogue controls (nis2-qnrcs v1, by family: the level suffix is ignored) whose actions usually reduce a risk to an
 * asset of each type. Only an ordering hint for the picker: every action of the roadmap stays available.
 */
const CONTROLS_BY_ASSET_TYPE: Record<AssetType, string[]> = {
  server: ['PR.GA-3', 'PR.SD-5', 'ID.GA-7', 'DE.MC-4', 'PR.SP-1'],
  storage: ['PR.SD-5', 'PR.SD-1', 'PR.SD-2'],
  database: ['PR.SD-5', 'PR.SD-2', 'PR.GA-5'],
  application: ['PR.GA-1', 'PR.GA-3', 'ID.GA-7', 'PR.SP-4'],
  network: ['PR.RI-1', 'DE.MC-1', 'PR.GA-7'],
  'cloud-service': ['PR.GA-3', 'GR.CA-5', 'PR.SD-5'],
  'ot-system': ['PR.RI-1', 'PR.GA-7', 'GR.CO-5'],
  vendor: [],
  equipment: ['DE.MC-4', 'ID.GA-1', 'PR.FC-1', 'PR.GA-6'],
  other: [],
}

/** Whether [action] is suggested for an asset of [type]. A risk to the whole organization gets no suggestions. */
export function isSuggested(action: Pick<RoadmapAction, 'controlId'>, type: AssetType | null | undefined): boolean {
  if (!type || !action.controlId) return false
  return CONTROLS_BY_ASSET_TYPE[type].some((family) => action.controlId === family || action.controlId!.startsWith(`${family}-`))
}

/** Suggested actions first, then the roadmap's planned order (`baseRank`). */
export function orderForPicker<T extends Pick<RoadmapAction, 'controlId' | 'baseRank'>>(actions: T[], type: AssetType | null | undefined): T[] {
  return [...actions].sort(
    (a, b) => Number(isSuggested(b, type)) - Number(isSuggested(a, type)) || a.baseRank - b.baseRank,
  )
}
