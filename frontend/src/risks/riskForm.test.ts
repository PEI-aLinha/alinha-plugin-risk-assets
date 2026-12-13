import { describe, expect, it } from 'vitest'
import { RESIDUAL_ABOVE_CURRENT, emptyForm, firstStepWithError, formOf, isFormField, isSameForm, toInput, validate } from './riskForm'
import { RISKS } from '../test/fixtures'

describe('riskForm', () => {
  it('checks what the server checks, with the same messages', () => {
    expect(validate(emptyForm())).toEqual({
      threat: 'Descreva o que pode acontecer.', likelihood: 'Escolha a probabilidade.', impact: 'Escolha o impacto.',
    })
    const long = { ...emptyForm(), threat: 'x'.repeat(201), vulnerability: 'y'.repeat(501), likelihood: 1, impact: 1 }
    expect(validate(long)).toEqual({ threat: 'Use no máximo 200 caracteres.', vulnerability: 'Use no máximo 500 caracteres.' })
  })

  it('checks only the fields asked for', () => {
    expect(validate(emptyForm(), ['likelihood'])).toEqual({ likelihood: 'Escolha a probabilidade.' })
  })

  it('builds the request body with trimmed text and nulls for what is empty', () => {
    const form = { ...emptyForm('a1'), threat: '  Ransomware ', vulnerability: '   ', likelihood: 2, impact: 3 }
    expect(toInput(form)).toEqual({ assetId: 'a1', threat: 'Ransomware', vulnerability: null, likelihood: 2, impact: 3, treatment: null, ownerId: null, acceptanceJustification: null, plainLanguage: null, actionIds: [], proposedActions: [], description: null, reviewMonths: null, residualLikelihood: null, residualImpact: null, exposureMinEur: null, exposureMaxEur: null, mitigationCostEur: null, mitigationDueOn: null })
  })

  it('asks why a risk is accepted, and sends the reason only with accept', () => {
    const form = { ...emptyForm(), threat: 'Phishing', likelihood: 1, impact: 1, treatment: 'accept' as const }
    expect(validate(form)).toEqual({ acceptanceJustification: 'Explique porque é que a empresa aceita este risco.' })
    expect(validate({ ...form, acceptanceJustification: 'z'.repeat(1001) }))
      .toEqual({ acceptanceJustification: 'Use no máximo 1000 caracteres.' })
    const accepted = { ...form, acceptanceJustification: ' Custo maior que o impacto. ', plainLanguage: ' Um email falso. ' }
    expect(toInput(accepted)).toMatchObject({ acceptanceJustification: 'Custo maior que o impacto.', plainLanguage: 'Um email falso.' })
    expect(toInput({ ...accepted, treatment: 'mitigate' }).acceptanceJustification).toBeNull()
    expect(validate({ ...form, treatment: 'mitigate', actionIds: ['a'], plainLanguage: 'p'.repeat(301) }))
      .toEqual({ plainLanguage: 'Use no máximo 300 caracteres.' })
  })

  it('asks for a roadmap action to mitigate, in the Tratar step, and sends actions only with mitigate', () => {
    const form = { ...emptyForm(), threat: 'Ransomware', likelihood: 2, impact: 3, treatment: 'mitigate' as const }
    expect(validate(form)).toEqual({
      actionIds: 'Para mitigar, ligue pelo menos uma ação do roadmap (ou proponha uma nova).',
    })
    expect(firstStepWithError(validate(form))).toBe(2)
    expect(toInput({ ...form, actionIds: ['a', 'a', 'b'] }).actionIds).toEqual(['a', 'b'])
    expect(toInput({ ...form, treatment: 'accept', acceptanceJustification: 'x', actionIds: ['a'] }).actionIds).toEqual([])
  })

  it('names the chosen roadmap only when it proposes new actions', () => {
    const form = { ...emptyForm(), threat: 'Ransomware', likelihood: 2, impact: 3, treatment: 'mitigate' as const }
    expect(toInput({ ...form, proposedActions: ['Medir o tempo de resposta'] }, 'soc-cmm').roadmapFramework).toBe('soc-cmm')
    expect(toInput({ ...form, proposedActions: ['Medir o tempo de resposta'] })).not.toHaveProperty('roadmapFramework')
    expect(toInput({ ...form, actionIds: ['a'] }, 'soc-cmm')).not.toHaveProperty('roadmapFramework')
  })

  it('compares the linked actions as a set', () => {
    const form = { ...emptyForm(), actionIds: ['a', 'b'] }
    expect(isSameForm(form, { ...form, actionIds: ['b', 'a'] })).toBe(true)
    expect(isSameForm(form, { ...form, actionIds: ['a'] })).toBe(false)
  })

  it('finds the step of the first error', () => {
    expect(firstStepWithError({ ownerId: 'x', impact: 'y' })).toBe(1)
    expect(firstStepWithError({ assetId: 'x' })).toBe(0)
    expect(firstStepWithError({})).toBeNull()
  })

  it('knows its fields and when the form changed', () => {
    expect(isFormField('ownerId')).toBe(true)
    expect(isFormField('version')).toBe(false)
    const saved = formOf(RISKS[0])
    expect(isSameForm(saved, formOf(RISKS[0]))).toBe(true)
    expect(isSameForm(saved, { ...saved, threat: 'Outro' })).toBe(false)
  })

  it('asks for 5 characters of threat and 10 of justification, as in the prototype', () => {
    const form = { ...emptyForm(), threat: 'Fogo', likelihood: 1, impact: 1, treatment: 'accept' as const, acceptanceJustification: 'Caro dema' }
    expect(validate(form)).toEqual({
      threat: 'Descreva a ameaça com pelo menos 5 caracteres.',
      acceptanceJustification: 'Explique com pelo menos 10 caracteres porque é que a empresa aceita este risco.',
    })
    expect(validate(form, undefined, form)).toEqual({})
  })

  it('keeps a risk mitigated before links were required valid without links', () => {
    const legacy = { ...emptyForm(), threat: 'Ransomware', likelihood: 1, impact: 1, treatment: 'mitigate' as const }
    expect(validate(legacy, undefined, legacy)).toEqual({})
    expect(validate(legacy, undefined, { ...legacy, actionIds: ['a'] })).toHaveProperty('actionIds')
  })

  it('checks the residual risk like the server: both values, never above the current risk', () => {
    const base = { ...emptyForm(), threat: 'Ransomware', likelihood: 2, impact: 2, hasResidual: true }
    expect(validate(base)).toEqual({ residualLikelihood: 'Indique a probabilidade e o impacto previstos depois do tratamento.' })
    expect(validate({ ...base, residualLikelihood: 3, residualImpact: 2 })).toEqual({ residualLikelihood: RESIDUAL_ABOVE_CURRENT })
    expect(validate({ ...base, residualLikelihood: 1, residualImpact: 2 })).toEqual({})
    expect(firstStepWithError({ residualLikelihood: 'x' })).toBe(2)
    // Turned off, the values are kept in the form but not sent.
    expect(toInput({ ...base, hasResidual: false, residualLikelihood: 1, residualImpact: 1 }))
      .toMatchObject({ residualLikelihood: null, residualImpact: null })
  })

  it('sends what the mitigation costs and by when only with the mitigate treatment, and checks the cost like the server', () => {
    const base = { ...emptyForm(), threat: 'Ransomware', likelihood: 1, impact: 1, treatment: 'mitigate' as const, actionIds: ['x'], mitigationCostEur: '4 500', mitigationDueOn: '2027-03-31' }
    expect(validate(base)).toEqual({})
    expect(toInput(base)).toMatchObject({ mitigationCostEur: 4500, mitigationDueOn: '2027-03-31' })
    expect(toInput({ ...base, mitigationCostEur: '', mitigationDueOn: '' })).toMatchObject({ mitigationCostEur: null, mitigationDueOn: null })
    // Kept in the form while another treatment is chosen, never sent.
    expect(toInput({ ...base, treatment: 'avoid' })).toMatchObject({ mitigationCostEur: null, mitigationDueOn: null })
    expect(validate({ ...base, treatment: 'avoid', mitigationCostEur: 'abc' })).toEqual({})
    const range = 'Indique um valor inteiro em euros, entre 0 e 1 000 000 000.'
    expect(validate({ ...base, mitigationCostEur: '-1' })).toEqual({ mitigationCostEur: range })
    expect(validate({ ...base, mitigationCostEur: '1000000001' })).toEqual({ mitigationCostEur: range })
    expect(firstStepWithError({ mitigationCostEur: 'x' })).toBe(2)
    expect(formOf({ ...RISKS[0], mitigationCostEur: 900, mitigationDueOn: '2027-01-15' })).toMatchObject({ mitigationCostEur: '900', mitigationDueOn: '2027-01-15' })
  })

  it('checks the exposure estimate like the server: both amounts or neither, whole euros, min not above max', () => {
    const base = { ...emptyForm(), threat: 'Ransomware', likelihood: 1, impact: 1 }
    expect(validate(base)).toEqual({})
    expect(validate({ ...base, exposureMinEur: '1000' })).toEqual({ exposureMaxEur: 'Indique também o valor máximo da exposição.' })
    expect(validate({ ...base, exposureMaxEur: '1000' })).toEqual({ exposureMinEur: 'Indique também o valor mínimo da exposição.' })
    expect(validate({ ...base, exposureMinEur: '5000', exposureMaxEur: '1000' }))
      .toEqual({ exposureMaxEur: 'O valor máximo não pode ser menor do que o mínimo.' })
    const range = 'Indique um valor inteiro em euros, entre 0 e 1 000 000 000.'
    expect(validate({ ...base, exposureMinEur: '-1', exposureMaxEur: '10' })).toEqual({ exposureMinEur: range })
    expect(validate({ ...base, exposureMinEur: '1,5', exposureMaxEur: '10' })).toEqual({ exposureMinEur: range })
    expect(validate({ ...base, exposureMinEur: '0', exposureMaxEur: '1000000001' })).toEqual({ exposureMaxEur: range })
    expect(validate({ ...base, exposureMinEur: '0', exposureMaxEur: '1 000 000 000' })).toEqual({})
    expect(firstStepWithError({ exposureMaxEur: 'x' })).toBe(1)
  })

  it('sends the exposure as numbers, ignoring spaces, and reads it back as text', () => {
    const form = { ...emptyForm(), threat: 'Ransomware', likelihood: 1, impact: 1, exposureMinEur: ' 1 000 ', exposureMaxEur: '25000' }
    expect(toInput(form)).toMatchObject({ exposureMinEur: 1000, exposureMaxEur: 25000 })
    expect(toInput(emptyForm())).toMatchObject({ exposureMinEur: null, exposureMaxEur: null })
    expect(formOf({ ...RISKS[0], exposureMinEur: 0, exposureMaxEur: 500 })).toMatchObject({ exposureMinEur: '0', exposureMaxEur: '500' })
    expect(formOf(RISKS[0])).toMatchObject({ exposureMinEur: '', exposureMaxEur: '' })
  })

  it('sends the description and the review period, and reads them back', () => {
    const form = { ...emptyForm(), threat: 'Ransomware', likelihood: 1, impact: 1, description: '  Detalhe  ', reviewMonths: 6 as const }
    expect(toInput(form)).toMatchObject({ description: 'Detalhe', reviewMonths: 6 })
    expect(validate({ ...form, description: 'd'.repeat(2001) })).toEqual({ description: 'Use no máximo 2000 caracteres.' })
    expect(formOf(RISKS[0])).toMatchObject({ reviewMonths: 6, hasResidual: true, residualLikelihood: 1, residualImpact: 2 })
    expect(isFormField('reviewMonths')).toBe(true)
  })
})
