import type { Asset, AssetInput, AssetType, AssetUpdate, Criticality } from './types'

/** The asset form's values: text as typed, `type` empty until chosen. */
export interface AssetFormValues {
  name: string
  type: AssetType | ''
  description: string
  owner: string
  criticality: Criticality
  serviceIds: string[]
}

export type AssetField = 'name' | 'type' | 'owner' | 'description' | 'serviceIds'
export type AssetErrors = Partial<Record<AssetField, string>>

/** Limits from the contract (`AssetInput`). */
const NAME_MAX = 200

export function emptyValues(): AssetFormValues {
  return { name: '', type: '', description: '', owner: '', criticality: 'high', serviceIds: [] }
}

export function valuesFromAsset(a: Asset): AssetFormValues {
  return {
    name: a.name, type: a.type, description: a.description ?? '', owner: a.owner, criticality: a.criticality,
    serviceIds: [...a.serviceIds],
  }
}

/** The form's own checks, worded as in the prototype; the server checks the rest (unique name, known services). */
export function validateAsset(v: AssetFormValues): AssetErrors {
  const errors: AssetErrors = {}
  const name = v.name.trim()
  if (name.length < 2) errors.name = 'Indique o nome do ativo (pelo menos 2 letras).'
  else if (name.length > NAME_MAX) errors.name = 'O nome é demasiado longo.'
  if (!v.type) errors.type = 'Escolha o tipo de ativo.'
  if (!v.owner.trim()) errors.owner = 'Indique quem é responsável.'
  return errors
}

export function toInput(v: AssetFormValues): AssetInput {
  return {
    name: v.name.trim(),
    type: v.type as AssetType,
    owner: v.owner.trim(),
    description: v.description.trim() || null,
    criticality: v.criticality,
    serviceIds: v.serviceIds,
  }
}

/** An update always carries the version read and every service (`[]` unlinks them all), as `AssetUpdate` asks. */
export function toUpdate(v: AssetFormValues, version: number): AssetUpdate {
  return { ...toInput(v), version, serviceIds: v.serviceIds }
}

export const isAssetField = (field: string): field is AssetField =>
  ['name', 'type', 'owner', 'description', 'serviceIds'].includes(field)
