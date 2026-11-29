import { describe, expect, it } from 'vitest'
import { emptyForm, firstStepWithError, formOf, isFormField, isSameForm, toInput, validate } from './riskForm'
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
    expect(toInput(form)).toEqual({ assetId: 'a1', threat: 'Ransomware', vulnerability: null, likelihood: 2, impact: 3, treatment: null, ownerId: null })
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
})
