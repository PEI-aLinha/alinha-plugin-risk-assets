import { describe, expect, it } from 'vitest'
import { emptyValues, toInput, toUpdate, validateAsset, valuesFromAsset } from './assetFormModel'
import { ERP } from '../test/assetFixtures'

const valid = { ...emptyValues(), name: 'NAS', type: 'storage' as const, owner: 'Equipa de TI' }

describe('asset form', () => {
  it('starts empty with high criticality, as the prototype', () => {
    expect(emptyValues()).toEqual({ name: '', type: '', description: '', owner: '', criticality: 'high', serviceIds: [] })
  })

  it('asks for a name of at least 2 letters and at most 200', () => {
    expect(validateAsset({ ...valid, name: ' A ' }).name).toBe('Indique o nome do ativo (pelo menos 2 letras).')
    expect(validateAsset({ ...valid, name: 'x'.repeat(201) }).name).toBe('O nome é demasiado longo.')
  })

  it('asks for the type and the owner', () => {
    expect(validateAsset({ ...valid, type: '' }).type).toBe('Escolha o tipo de ativo.')
    expect(validateAsset({ ...valid, owner: '  ' }).owner).toBe('Indique quem é responsável.')
    expect(validateAsset(valid)).toEqual({})
  })

  it('sends trimmed text and null for an empty description', () => {
    expect(toInput({ ...valid, name: ' NAS ', owner: ' TI ', description: ' ', serviceIds: ['s1'] })).toEqual({
      name: 'NAS', type: 'storage', owner: 'TI', description: null, criticality: 'high', serviceIds: ['s1'],
    })
  })

  it('always sends the version and the full set of services on update, even when empty', () => {
    const update = toUpdate({ ...valuesFromAsset(ERP), serviceIds: [] }, ERP.version)
    expect(update.version).toBe(ERP.version)
    expect(update.serviceIds).toEqual([])
  })

  it('reads an asset back into the form', () => {
    expect(valuesFromAsset(ERP)).toEqual({
      name: 'ERP', type: 'application', description: '', owner: 'Equipa de TI', criticality: 'high', serviceIds: ['s1', 's2'],
    })
  })
})
