import { errorMessage } from '@alinha/plugin-sdk'
import { Checkbox, Field, RadioGroup, RiskBadge, Select, TextArea, TextInput, levelForScore, type RadioOption, type SelectOption } from '@alinha/ui'
import { WithHelp } from './HelpToggle'
import { RoadmapActionPicker } from './RoadmapActionPicker'
import type { RiskErrors, RiskForm } from './riskForm'
import { ACCEPTANCE_JUSTIFICATION_MAX, DESCRIPTION_MAX, PLAIN_LANGUAGE_MAX, THREAT_MAX, VULNERABILITY_MAX } from './riskForm'
import { ASSET_REMOVED, ASSET_TYPE_LABEL, REVIEW_OPTIONS, TREATMENTS, type Asset, type AssetType, type RiskMatrixConfig, type RiskOwner, type RiskTreatment } from './types'

const LEVEL_WORD = { low: 'Baixo', medium: 'Médio', high: 'Alto' } as const

/** Radix Select cannot hold an empty value: this one stands for "no asset" / "no owner". */
const NONE = 'none'

export interface FieldsProps {
  form: RiskForm
  errors: RiskErrors
  onChange: (patch: Partial<RiskForm>) => void
}

export function IdentifyFields({ form, errors, onChange, assets }: FieldsProps & { assets: { data?: Asset[]; isPending: boolean; error: unknown } }) {
  const options: SelectOption[] = [
    { value: NONE, label: 'Sem ativo concreto', hint: 'O risco é sobre a organização no seu todo.' },
    ...(assets.data ?? []).map((a) => ({ value: a.id, label: a.name, hint: ASSET_TYPE_LABEL[a.type] })),
  ]
  if (form.assetId && !options.some((o) => o.value === form.assetId)) options.push({ value: form.assetId, label: ASSET_REMOVED })
  const hint = assets.error
    ? errorMessage(assets.error)
    : assets.isPending
      ? 'A carregar os ativos…'
      : 'Equipamentos, sistemas e dados importantes para a empresa, do inventário de ativos.'
  return (
    <>
      <WithHelp term="ativo">
        <Field label="Ativo afetado" optional hint={hint} error={errors.assetId}>
          {(p) => (
            <Select id={p.id} describedBy={p.describedBy} invalid={p.invalid} options={options}
              value={form.assetId ?? NONE} onChange={(v) => onChange({ assetId: v === NONE ? null : v })} />
          )}
        </Field>
      </WithHelp>
      <WithHelp term="ameaca">
        <Field label="Ameaça" hint="O que pode correr mal, em poucas palavras." error={errors.threat}>
          {(p) => (
            <TextInput id={p.id} aria-describedby={p.describedBy} aria-required={p.required} invalid={p.invalid}
              maxLength={THREAT_MAX} placeholder="Ex.: Ransomware no servidor de produção"
              value={form.threat} onChange={(e) => onChange({ threat: e.target.value })} />
          )}
        </Field>
      </WithHelp>
      <Field label="Fragilidade" optional hint="O que deixa a ameaça acontecer. Ex.: cópias de segurança no mesmo servidor."
        error={errors.vulnerability}>
        {(p) => (
          <TextArea id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} maxLength={VULNERABILITY_MAX}
            value={form.vulnerability} onChange={(e) => onChange({ vulnerability: e.target.value })} />
        )}
      </Field>
      <Field label="Descrição" optional hint="O que pode acontecer e porquê. Para a equipa técnica." error={errors.description}>
        {(p) => (
          <TextArea id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} maxLength={DESCRIPTION_MAX}
            value={form.description} onChange={(e) => onChange({ description: e.target.value })} />
        )}
      </Field>
      <Field label="O que isto significa para a empresa" optional hint="Uma frase simples que o responsável vê."
        error={errors.plainLanguage}>
        {(p) => (
          <TextInput id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} maxLength={PLAIN_LANGUAGE_MAX}
            placeholder="Ex.: Um vírus pode bloquear o servidor e parar a produção durante dias."
            value={form.plainLanguage} onChange={(e) => onChange({ plainLanguage: e.target.value })} />
        )}
      </Field>
    </>
  )
}

/** The scale's values as options; a value saved under an older, larger scale stays choosable as it is. */
function scaleOptions(steps: RiskMatrixConfig['likelihood'], current: number | null): RadioOption<string>[] {
  const options = steps.map((s) => ({ value: String(s.value), label: s.label, hint: s.description }))
  if (current !== null && !steps.some((s) => s.value === current)) {
    options.push({ value: String(current), label: `Valor ${current}`, hint: 'Valor de uma escala anterior. Pode mantê-lo ou escolher outro.' })
  }
  return options
}

export function AssessFields({ form, errors, onChange, matrix }: FieldsProps & { matrix: RiskMatrixConfig }) {
  const nothingChosen = form.likelihood === null && form.impact === null
  return (
    <>
      {nothingChosen && <p className="text-[0.8125rem] text-muted">Escolha um nível. Cada um tem uma explicação curta.</p>}
      <RadioGroup name="likelihood" legend="Probabilidade" columns={matrix.likelihood.length <= 3 ? 3 : 1}
        options={scaleOptions(matrix.likelihood, form.likelihood)} value={form.likelihood === null ? null : String(form.likelihood)}
        onChange={(v) => onChange({ likelihood: Number(v) })} error={errors.likelihood} />
      <RadioGroup name="impact" legend="Impacto" columns={matrix.impact.length <= 3 ? 3 : 1}
        options={scaleOptions(matrix.impact, form.impact)} value={form.impact === null ? null : String(form.impact)}
        onChange={(v) => onChange({ impact: Number(v) })} error={errors.impact} />
      <LevelPreview form={form} matrix={matrix} />
      <ExposureFields form={form} errors={errors} onChange={onChange} />
    </>
  )
}

/** The company's own estimate of what the risk could cost (optional): a range in euros, never calculated. */
function ExposureFields({ form, errors, onChange }: FieldsProps) {
  const input = (key: 'exposureMinEur' | 'exposureMaxEur') => (p: { id: string; describedBy?: string; invalid: boolean }) => (
    <TextInput id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} inputMode="numeric" autoComplete="off"
      placeholder="Ex.: 25000" value={form[key]} onChange={(e) => onChange({ [key]: e.target.value })} />
  )
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-sm font-semibold text-ink-soft">
        Exposição estimada (€)<span className="font-normal text-muted"> (opcional)</span>
      </legend>
      <p className="text-sm text-muted">
        É a estimativa da própria empresa, não é calculada pelo sistema. Indique o intervalo do prejuízo possível, em euros.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Mínimo (€)" error={errors.exposureMinEur}>{input('exposureMinEur')}</Field>
        <Field label="Máximo (€)" error={errors.exposureMaxEur}>{input('exposureMaxEur')}</Field>
      </div>
    </fieldset>
  )
}

/**
 * What the server will calculate, before saving: the same bands the server sent (`GET /risk-matrix`). Once saved,
 * the page shows the level the server returns, never this.
 */
export function LevelPreview({ form, matrix, title = 'Nível de risco · calculado pelo sistema' }: {
  form: Pick<RiskForm, 'likelihood' | 'impact'>
  matrix: RiskMatrixConfig
  title?: string
}) {
  const { likelihood, impact } = form
  const known = likelihood !== null && impact !== null
  const level = known ? levelForScore(likelihood * impact, matrix.bands) : null
  const label = (steps: RiskMatrixConfig['likelihood'], v: number) => steps.find((s) => s.value === v)?.label ?? String(v)
  return (
    <div className="flex items-center justify-between gap-4 rounded-[12px] border border-line-soft bg-paper-soft px-4 py-3.5" aria-live="polite">
      <div className="min-w-0">
        <p className="text-[0.8125rem] font-semibold text-ink-soft">{title}</p>
        <p className="mt-1 text-[0.9375rem] font-bold text-ink">
          {known
            ? `${label(matrix.likelihood, likelihood)} × ${label(matrix.impact, impact)} = ${level ? LEVEL_WORD[level] : 'sem nível'}`
            : 'Escolha a probabilidade e o impacto.'}
        </p>
        {known && (
          <p className="text-[0.8125rem] text-ink-soft">Regra: probabilidade × impacto = {likelihood} × {impact} = {likelihood * impact}</p>
        )}
      </div>
      {level && <RiskBadge level={level} size="lg" />}
    </div>
  )
}

export function TreatFields({ form, errors, onChange, owners, assetType, matrix }: FieldsProps & {
  owners: { data?: RiskOwner[]; isPending: boolean; error: unknown }
  matrix: RiskMatrixConfig
  /** Type of the asset at risk, to suggest roadmap actions; none for a risk to the whole organization. */
  assetType?: AssetType | null
}) {
  const options: SelectOption[] = [
    { value: NONE, label: 'Sem responsável' },
    ...(owners.data ?? []).map((o) => ({ value: o.id, label: o.name })),
  ]
  if (form.ownerId && owners.data && !options.some((o) => o.value === form.ownerId)) {
    options.push({ value: form.ownerId, label: 'Pessoa que já não está na organização' })
  }
  const hint = owners.error
    ? errorMessage(owners.error)
    : owners.isPending
      ? 'A carregar as pessoas da organização…'
      : 'Pessoa da empresa que acompanha o risco. Recebe as ações ligadas.'
  return (
    <>
      <RadioGroup<RiskTreatment> name="treatment" legend="Tratamento (ISO/IEC 27005, opcional)" columns={2}
        options={TREATMENTS} value={form.treatment} onChange={(v) => onChange({ treatment: v })} error={errors.treatment} />
      {form.treatment === 'accept' && (
        <Field label="Justificação da aceitação" hint="Porque é que a empresa aceita este risco sem o tratar."
          error={errors.acceptanceJustification}>
          {(p) => (
            <TextArea id={p.id} aria-describedby={p.describedBy} aria-required={p.required} invalid={p.invalid}
              maxLength={ACCEPTANCE_JUSTIFICATION_MAX}
              placeholder="Ex.: o custo de tratar é maior do que o impacto previsto; revemos na revisão trimestral."
              value={form.acceptanceJustification} onChange={(e) => onChange({ acceptanceJustification: e.target.value })} />
          )}
        </Field>
      )}
      {form.treatment === 'mitigate' && (
        <RoadmapActionPicker value={form.actionIds} onChange={(actionIds) => onChange({ actionIds })}
          proposed={form.proposedActions} onProposedChange={(proposedActions) => onChange({ proposedActions })}
          assetType={assetType} error={errors.actionIds ?? errors.proposedActions} />
      )}
      {form.treatment === 'mitigate' && <MitigationFields form={form} errors={errors} onChange={onChange} />}
      <ResidualFields form={form} errors={errors} onChange={onChange} matrix={matrix} />
      <Field label="Próxima revisão" optional hint="Quando voltar a olhar para este risco." error={errors.reviewMonths}>
        {(p) => (
          <Select id={p.id} describedBy={p.describedBy} invalid={p.invalid}
            options={[{ value: NONE, label: 'Sem data de revisão' }, ...REVIEW_OPTIONS.map((o) => ({ value: String(o.value), label: o.label }))]}
            value={form.reviewMonths === null ? NONE : String(form.reviewMonths)}
            onChange={(v) => onChange({ reviewMonths: v === NONE ? null : (Number(v) as RiskForm['reviewMonths']) })} />
        )}
      </Field>
      <Field label="Responsável pelo risco" optional hint={hint} error={errors.ownerId}>
        {(p) => (
          <Select id={p.id} describedBy={p.describedBy} invalid={p.invalid} options={options} disabled={owners.isPending && !owners.error}
            value={form.ownerId ?? NONE} onChange={(v) => onChange({ ownerId: v === NONE ? null : v })} />
        )}
      </Field>
    </>
  )
}

/** What treating the risk should cost and by when (both optional): the company's own figures, never calculated. */
function MitigationFields({ form, errors, onChange }: FieldsProps) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-sm font-semibold text-ink-soft">
        Custo e prazo do tratamento<span className="font-normal text-muted"> (opcional)</span>
      </legend>
      <p className="text-sm text-muted">Quanto a empresa espera gastar para reduzir este risco e até quando. São valores seus, não calculados pelo sistema.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Custo previsto (€)" error={errors.mitigationCostEur}>
          {(p) => (
            <TextInput id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} inputMode="numeric" autoComplete="off"
              placeholder="Ex.: 4500" value={form.mitigationCostEur} onChange={(e) => onChange({ mitigationCostEur: e.target.value })} />
          )}
        </Field>
        <Field label="Concluir até" error={errors.mitigationDueOn}>
          {(p) => (
            <TextInput id={p.id} type="date" aria-describedby={p.describedBy} invalid={p.invalid}
              value={form.mitigationDueOn} onChange={(e) => onChange({ mitigationDueOn: e.target.value })} />
          )}
        </Field>
      </div>
    </fieldset>
  )
}

/** The residual risk (optional): likelihood and impact expected after the treatment, with the level it gives. */
function ResidualFields({ form, errors, onChange, matrix }: FieldsProps & { matrix: RiskMatrixConfig }) {
  const preview = { ...form, likelihood: form.residualLikelihood, impact: form.residualImpact }
  return (
    <div className="flex flex-col gap-3">
      <Checkbox label="Indicar o risco residual previsto" hint="O risco que fica depois do tratamento. Opcional."
        checked={form.hasResidual} onChange={(e) => onChange({ hasResidual: e.target.checked })} />
      {form.hasResidual && (
        <div className="flex flex-col gap-3 rounded-[12px] border border-line-soft p-4">
          <RadioGroup name="residualLikelihood" legend="Probabilidade depois do tratamento" columns={matrix.likelihood.length <= 3 ? 3 : 1}
            options={scaleOptions(matrix.likelihood, form.residualLikelihood)}
            value={form.residualLikelihood === null ? null : String(form.residualLikelihood)}
            onChange={(v) => onChange({ residualLikelihood: Number(v) })} error={errors.residualLikelihood} />
          <RadioGroup name="residualImpact" legend="Impacto depois do tratamento" columns={matrix.impact.length <= 3 ? 3 : 1}
            options={scaleOptions(matrix.impact, form.residualImpact)}
            value={form.residualImpact === null ? null : String(form.residualImpact)}
            onChange={(v) => onChange({ residualImpact: Number(v) })} />
          <LevelPreview form={preview} matrix={matrix} title="Risco residual · calculado pelo sistema" />
        </div>
      )}
    </div>
  )
}
