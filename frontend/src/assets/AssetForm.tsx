import type { FormEvent, ReactNode } from 'react'
import { Checkbox, Field, Segmented, Select, TextArea, TextInput } from '@alinha/ui'
import type { AssetErrors, AssetFormValues } from './assetFormModel'
import { ASSET_TYPE_LABEL, CRITICALITY_OPTIONS, type AssetType, type Criticality, type CriticalService } from './types'

interface AssetFieldsProps {
  id: string
  values: AssetFormValues
  onChange: (v: AssetFormValues) => void
  services: CriticalService[]
  errors: AssetErrors
}

/**
 * The asset's fields, as in the prototype. Differences the backend imposes: several services (checkboxes), the
 * owner as free text, and no location or dependencies.
 */
export function AssetFields({ id, values: v, onChange, services, errors }: AssetFieldsProps) {
  const set = <K extends keyof AssetFormValues>(k: K, value: AssetFormValues[K]) => onChange({ ...v, [k]: value })
  const toggle = (serviceId: string, on: boolean) =>
    set('serviceIds', on ? [...v.serviceIds, serviceId] : v.serviceIds.filter((s) => s !== serviceId))
  return (
    <div className="flex flex-col gap-4">
      <Field label="Nome" error={errors.name} hint="Como a equipa conhece o ativo. Ex.: Servidor de produção.">
        {(p) => <TextInput id={p.id} aria-describedby={p.describedBy} aria-required={p.required} invalid={p.invalid} value={v.name} onChange={(e) => set('name', e.target.value)} autoComplete="off" />}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Tipo" error={errors.type}>
          {(p) => (
            <Select id={p.id} ariaLabel="Tipo" describedBy={p.describedBy} invalid={p.invalid} value={v.type} onChange={(x) => set('type', x as AssetType)}
              options={Object.entries(ASSET_TYPE_LABEL).map(([value, label]) => ({ value, label }))} />
          )}
        </Field>
        <Field label="Responsável" error={errors.owner} hint="Nome ou função de quem responde pelo ativo.">
          {(p) => <TextInput id={p.id} aria-describedby={p.describedBy} aria-required={p.required} invalid={p.invalid} value={v.owner} onChange={(e) => set('owner', e.target.value)} autoComplete="off" />}
        </Field>
      </div>
      {v.type === 'vendor' && (
        <Field label="Próxima revisão" optional error={errors.nextReviewOn} hint="Quando vai rever este fornecedor de novo.">
          {(p) => <TextInput id={p.id} type="date" aria-describedby={p.describedBy} invalid={p.invalid} value={v.nextReviewOn} onChange={(e) => set('nextReviewOn', e.target.value)} />}
        </Field>
      )}
      <fieldset className="flex flex-col gap-2"
        aria-describedby={errors.serviceIds ? `${id}-services-hint ${id}-services-error` : `${id}-services-hint`}>
        <legend className="text-[0.8125rem] font-semibold text-ink-soft">Serviços críticos que suporta</legend>
        <p id={`${id}-services-hint`} className="-mt-1 text-[0.8125rem] text-muted">Se este ativo falhar, que atividade da empresa para?</p>
        {services.length === 0
          ? <p className="text-[0.8125rem] text-ink-soft">Ainda não há serviços críticos definidos.</p>
          : services.map((s) => (
              <Checkbox key={s.id} label={s.name} checked={v.serviceIds.includes(s.id)} onChange={(e) => toggle(s.id, e.target.checked)} />
            ))}
        {errors.serviceIds && <p id={`${id}-services-error`} role="alert" className="text-[0.8125rem] font-semibold text-danger">{errors.serviceIds}</p>}
      </fieldset>
      <div className="flex flex-col gap-2">
        <p id={`${id}-criticality`} className="text-[0.8125rem] font-semibold text-ink-soft">Criticidade</p>
        <Segmented labelledBy={`${id}-criticality`} value={v.criticality} onChange={(x: Criticality) => set('criticality', x)} options={CRITICALITY_OPTIONS} />
        <p className="text-[0.8125rem] text-muted">Alta: se falhar, a produção ou a faturação param. Média: atrasa o trabalho. Baixa: incómodo, resolve-se no dia.</p>
      </div>
      <Field label="Descrição" optional error={errors.description}>
        {(p) => <TextArea id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} value={v.description} onChange={(e) => set('description', e.target.value)} />}
      </Field>
    </div>
  )
}

export function FormShell({ onSubmit, children, id }: { onSubmit: () => void; children: ReactNode; id: string }) {
  return (
    <form id={id} noValidate onSubmit={(e: FormEvent) => { e.preventDefault(); onSubmit() }}>
      {children}
    </form>
  )
}
