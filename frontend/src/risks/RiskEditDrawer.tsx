import { useState, type FormEvent, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { errorMessage } from '@alinha/plugin-sdk'
import { Button, DiscardDialog, Drawer, Note, RiskBadge, Tabs, useToast } from '@alinha/ui'
import { useCanReadHistory } from '../history/EntityHistory'
import { RiskHistory } from './RiskHistory'
import { RiskStatusActions } from './RiskStatusActions'
import { ScenarioSuggestion } from './ScenarioSuggestion'
import { AssessFields, IdentifyFields, TreatFields } from './RiskFields'
import { formOf, toInput, validate } from './riskForm'
import { useAllAssets, useRiskOwners, useUpdateRisk } from './queries'
import { useRoadmapFramework } from './roadmapFramework'
import { serverErrors, useRiskFormState } from './useRiskFormState'
import { KEYS, type Risk, type RiskMatrixConfig } from './types'

/**
 * Edits a risk in one form (the wizard's three groups). Sends the version it was opened with: if someone saved in
 * the meantime the server answers 409 and the person reloads. The page keys this drawer by the risk's version, so a
 * reload opens it again with the saved data.
 */
export function RiskEditDrawer({ risk, matrix, onClose }: { risk: Risk; matrix: RiskMatrixConfig; onClose: (saved?: Risk) => void }) {
  const [initial] = useState(() => formOf(risk))
  const state = useRiskFormState(initial)
  const { form, errors } = state
  const [asking, setAsking] = useState(false)
  const [tab, setTab] = useState('risk')
  const canReadHistory = useCanReadHistory()
  const assets = useAllAssets()
  const owners = useRiskOwners()
  const update = useUpdateRisk(risk.id)
  const roadmapFramework = useRoadmapFramework()
  const queryClient = useQueryClient()
  const toast = useToast()
  const server = serverErrors(update.error)

  const save = (e: FormEvent) => {
    e.preventDefault()
    const own = validate(form, undefined, initial)
    if (Object.keys(own).length > 0) {
      state.fail(own)
      return
    }
    update.mutate({ ...toInput(form, roadmapFramework), version: risk.version }, {
      onSuccess: (saved) => {
        toast.show('Risco atualizado', 'success')
        onClose(saved)
      },
      onError: (error) => state.fail(serverErrors(error).fields, 'server'),
    })
  }

  const close = () => (state.dirty ? setAsking(true) : onClose())
  const formId = `risk-edit-${risk.id}`

  const formView = (
    <div ref={state.container}>
      {risk.status !== 'archived' && (
        <div className="mb-[18px]">
          <ScenarioSuggestion riskId={risk.id} form={form} dirty={state.dirty} onUse={state.change} />
        </div>
      )}
      <form id={formId} noValidate onSubmit={save} className="flex flex-col gap-[18px]">
        <Section title="Identificar"><IdentifyFields form={form} errors={errors} onChange={state.change} assets={assets} /></Section>
        <Section title="Avaliar"><AssessFields form={form} errors={errors} onChange={state.change} matrix={matrix} /></Section>
        <Section title="Tratar"><TreatFields form={form} errors={errors} onChange={state.change} owners={owners} matrix={matrix}
              assetType={assets.data?.find((a) => a.id === form.assetId)?.type} /></Section>
        {server.conflict && (
          <Note>
            <span className="flex flex-col items-start gap-2">
              <span>{errorMessage(update.error)}</span>
              <span>Ao recarregar, o que escreveu aqui é substituído pelo que está guardado.</span>
              <Button variant="secondary" size="sm" onClick={() => void queryClient.invalidateQueries({ queryKey: KEYS.risks })}>
                Recarregar o risco
              </Button>
            </span>
          </Note>
        )}
        {server.general && <p role="alert" className="text-[0.8125rem] font-semibold text-danger">{server.general}</p>}
      </form>
      <div className="mt-[18px]">
        {/* Saving the status closes the drawer, through the dirty guard so unsaved edits are not lost unasked. */}
        <RiskStatusActions risk={risk} onDone={close} />
      </div>
    </div>
  )

  return (
    <>
      <Drawer open onOpenChange={(o) => !o && close()} width={600} eyebrow="Registo de riscos · ISO/IEC 27005"
        title={risk.threat} chip={<RiskBadge level={risk.level} prefix="Risco " />}
        footer={(
          <>
            <Button variant="secondary" onClick={close}>{tab === 'risk' ? 'Cancelar' : 'Fechar'}</Button>
            {tab === 'risk' && (
              <Button type="submit" form={formId} loading={update.isPending} disabled={server.conflict}>Guardar alterações</Button>
            )}
          </>
        )}>
        {canReadHistory ? (
          <Tabs value={tab} onValueChange={setTab} tabs={[
            { value: 'risk', label: 'Risco', content: formView },
            { value: 'history', label: 'Histórico', content: <RiskHistory riskId={risk.id} /> },
          ]} />
        ) : formView}
      </Drawer>
      <DiscardDialog open={asking} what="as alterações" onKeep={() => setAsking(false)} onDiscard={() => onClose()} />
    </>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-[18px] border-b border-line-soft pb-[18px] last-of-type:border-b-0">
      <h3 className="text-[0.9375rem] font-bold text-ink">{title}</h3>
      {children}
    </section>
  )
}
