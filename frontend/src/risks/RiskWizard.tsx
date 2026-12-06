import { useState, type FormEvent } from 'react'
import { Button, Drawer, Stepper, useToast } from '@alinha/ui'
import { DiscardDialog } from './DiscardDialog'
import { AssessFields, IdentifyFields, TreatFields } from './RiskFields'
import { emptyForm, firstStepWithError, STEPS, toInput, validate } from './riskForm'
import { useAllAssets, useRegisterRisk, useRiskOwners } from './queries'
import { useRoadmapFramework } from './roadmapFramework'
import { serverErrors, useRiskFormState } from './useRiskFormState'
import { WHOLE_ORGANIZATION, type Asset, type Risk, type RiskMatrixConfig } from './types'

interface RiskWizardProps {
  matrix: RiskMatrixConfig
  /** Pre-selected asset (`?asset=` from the inventory). */
  assetId?: string | null
  onClose: (created?: Risk) => void
}

/** New risk in three steps (Identificar → Avaliar → Tratar), as in the prototype. Each step checks its own fields. */
export function RiskWizard({ matrix, assetId = null, onClose }: RiskWizardProps) {
  const [initial] = useState(() => emptyForm(assetId))
  const state = useRiskFormState(initial)
  const { form, errors } = state
  const [step, setStep] = useState(0)
  const [asking, setAsking] = useState(false)
  const assets = useAllAssets()
  const owners = useRiskOwners()
  const register = useRegisterRisk()
  const roadmapFramework = useRoadmapFramework()
  const toast = useToast()
  const server = serverErrors(register.error)
  const last = step === STEPS.length - 1

  const next = (e: FormEvent) => {
    e.preventDefault()
    const own = validate(form, last ? undefined : STEPS[step].fields)
    const failed = firstStepWithError(own)
    if (failed !== null) {
      setStep(failed)
      state.fail(own)
      return
    }
    if (!last) {
      setStep(step + 1)
      return
    }
    register.mutate(toInput(form, roadmapFramework), {
      onSuccess: (risk) => {
        toast.show(`Risco "${risk.threat}" registado`, 'success')
        onClose(risk)
      },
      onError: (error) => {
        const { fields } = serverErrors(error)
        const failedStep = firstStepWithError(fields)
        if (failedStep !== null) setStep(failedStep)
        state.fail(fields, 'server')
      },
    })
  }

  const close = () => (state.dirty ? setAsking(true) : onClose())
  const formId = 'risk-wizard'

  return (
    <>
      <Drawer open onOpenChange={(o) => !o && close()} width={600} eyebrow="Registo de riscos · ISO/IEC 27005"
        title="Novo risco" description="O nível é calculado pelo sistema a partir da probabilidade e do impacto."
        footer={(
          <>
            {step === 0
              ? <Button variant="secondary" onClick={close}>Cancelar</Button>
              : <Button variant="secondary" onClick={() => setStep(step - 1)}>Voltar</Button>}
            <Button type="submit" form={formId} loading={register.isPending}>{last ? 'Registar risco' : 'Seguinte'}</Button>
          </>
        )}>
        <div ref={state.container} className="flex flex-col gap-[18px]">
          <Stepper steps={STEPS} current={step} label="Passos do novo risco" onStepClick={setStep} />
          <p className="text-[0.8125rem] text-muted" aria-live="polite">
            Passo {step + 1} de {STEPS.length} · {STEPS[step].description}
          </p>
          {step > 0 && <Summary threat={form.threat} assetId={form.assetId} assets={assets.data} onChange={() => setStep(0)} />}
          <form id={formId} noValidate onSubmit={next} className="flex flex-col gap-[18px]">
            {step === 0 && <IdentifyFields form={form} errors={errors} onChange={state.change} assets={assets} />}
            {step === 1 && <AssessFields form={form} errors={errors} onChange={state.change} matrix={matrix} />}
            {step === 2 && <TreatFields form={form} errors={errors} onChange={state.change} owners={owners}
              assetType={assets.data?.find((a) => a.id === form.assetId)?.type} />}
            {server.general && <p role="alert" className="text-[0.8125rem] font-semibold text-danger">{server.general}</p>}
          </form>
        </div>
      </Drawer>
      <DiscardDialog open={asking} what="o novo risco" onKeep={() => setAsking(false)} onDiscard={() => onClose()} />
    </>
  )
}

function Summary({ threat, assetId, assets, onChange }: { threat: string; assetId: string | null; assets?: Asset[]; onChange: () => void }) {
  const asset = assetId ? assets?.find((a) => a.id === assetId)?.name : WHOLE_ORGANIZATION
  return (
    <div className="flex items-start justify-between gap-4 rounded-[12px] bg-paper-soft px-4 py-3">
      <div className="min-w-0">
        <p className="text-[0.75rem] font-semibold text-muted">Risco a registar</p>
        <p className="truncate font-bold text-ink">{threat.trim()}</p>
        {asset && <p className="text-[0.8125rem] text-ink-soft">{asset}</p>}
      </div>
      <Button variant="link" size="sm" onClick={onChange}>Alterar</Button>
    </div>
  )
}
