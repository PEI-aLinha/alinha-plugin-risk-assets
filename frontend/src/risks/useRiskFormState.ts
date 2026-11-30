import { useEffect, useRef, useState } from 'react'
import { ApiError, errorMessage, fieldErrors } from '@alinha/plugin-sdk'
import { isFormField, isSameForm, type RiskErrors, type RiskField, type RiskForm } from './riskForm'

/** The server's answer to a save, split into messages next to fields and one message for the whole form. */
export function serverErrors(error: unknown): { fields: RiskErrors; general: string | null; conflict: boolean } {
  if (!error) return { fields: {}, general: null, conflict: false }
  const conflict = error instanceof ApiError && error.status === 409
  const fields: RiskErrors = {}
  const others: string[] = []
  for (const [field, message] of Object.entries(fieldErrors(error))) {
    if (isFormField(field)) fields[field] = message
    else others.push(message) // e.g. `version`: the form cannot fix it, the person must reload
  }
  const general = conflict ? null : others[0] ?? (Object.keys(fields).length === 0 ? errorMessage(error) : null)
  return { fields, general, conflict }
}

/**
 * Form state shared by the wizard and the edit form: the values, the errors shown (the form's own checks after a
 * submit attempt, then the server's), and a focus move to the first invalid field after each failed attempt.
 */
export function useRiskFormState(initial: RiskForm) {
  const [form, setForm] = useState(initial)
  const [own, setOwn] = useState<RiskErrors>({})
  const [server, setServer] = useState<RiskErrors>({})
  const [attempts, setAttempts] = useState(0)
  const container = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (attempts > 0) focusFirstInvalid(container.current)
  }, [attempts])

  const change = (patch: Partial<RiskForm>) => {
    setForm((f) => ({ ...f, ...patch }))
    const touched = Object.keys(patch) as RiskField[]
    const without = (errors: RiskErrors) => Object.fromEntries(Object.entries(errors).filter(([k]) => !touched.includes(k as RiskField)))
    setOwn(without)
    setServer(without)
  }

  /** Shows [errors] (the form's own, or the server's) and moves the focus to the first one. */
  const fail = (errors: RiskErrors, from: 'own' | 'server' = 'own') => {
    if (from === 'own') setOwn(errors)
    else setServer(errors)
    setAttempts((n) => n + 1)
  }

  const reset = () => {
    setOwn({})
    setServer({})
  }

  return { form, change, errors: { ...own, ...server }, fail, reset, dirty: !isSameForm(form, initial), container }
}

/** A field marks itself with `aria-invalid` (an input, or the fieldset of a group); a group gets focus on its first control. */
function focusFirstInvalid(root: HTMLElement | null) {
  const invalid = root?.querySelector<HTMLElement>('[aria-invalid="true"]')
  if (!invalid) return
  const target = invalid.matches('input, textarea, button') ? invalid : invalid.querySelector<HTMLElement>('input, textarea, button')
  target?.focus()
}
