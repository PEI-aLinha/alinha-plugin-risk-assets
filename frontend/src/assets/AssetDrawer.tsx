import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ApiError, errorMessage, fieldErrors, useHost } from '@alinha/plugin-sdk'
import { Button, CriticalityBadge, DiscardDialog, Drawer, Modal, Note, Tabs, useToast, type TabDef } from '@alinha/ui'
import type { Risk } from '../risks/types'
import { AssetHistory } from './AssetHistory'
import { AssetRisks } from './AssetRisks'
import { AssetFields, FormShell } from './AssetForm'
import {
  emptyValues, isAssetField, toInput, toUpdate, validateAsset, valuesFromAsset, type AssetErrors, type AssetFormValues,
} from './assetFormModel'
import { serviceNames } from './filterState'
import { useDeleteAsset, useSaveAsset } from './queries'
import { isReviewOverdue } from './vendorReview'
import { shortDate } from '../risks/types'
import { ASSET_KEYS, ASSET_TYPE_LABEL, type Asset, type CriticalService } from './types'

interface Props {
  /** null with mode `new`. */
  asset: Asset | null
  mode: 'new' | 'view'
  services: CriticalService[]
  /** The register's risks; undefined without `risk:read`, and then there is no Riscos tab. */
  risks?: Risk[]
  area: 'client' | 'consultant'
  onClose: () => void
}

const FORM_ID = 'asset-form'

/** The server's answer to a save: messages next to fields, or one message for the whole form. */
function serverErrors(error: unknown): { fields: AssetErrors; general: string | null } {
  const fields: AssetErrors = {}
  const others: string[] = []
  for (const [field, message] of Object.entries(fieldErrors(error))) {
    if (isAssetField(field)) fields[field] = message
    else others.push(message)
  }
  return { fields, general: others[0] ?? (Object.keys(fields).length === 0 ? errorMessage(error) : null) }
}

/**
 * One asset: add it (`mode` new) or see, edit and remove it (prototype `AssetDrawer`). Who cannot edit sees the
 * details read-only. Removing asks first: there is no restore, so no "Anular".
 */
export function AssetDrawer({ asset, mode, services, risks, area, onClose }: Props) {
  const { can, organization } = useHost()
  const toast = useToast()
  const client = useQueryClient()
  const save = useSaveAsset()
  const remove = useDeleteAsset()
  const editable = mode === 'new' ? can('asset', 'create') : can('asset', 'edit')
  // The asset as it was when the form was filled: its version is the one sent. A background read changes the `asset`
  // prop but never the form; a stale version comes back as a 409, and the person chooses to reload.
  const [base, setBase] = useState(asset)
  const [initial, setInitial] = useState<AssetFormValues>(() => (asset ? valuesFromAsset(asset) : emptyValues()))
  const [values, setValues] = useState(initial)
  const [errors, setErrors] = useState<AssetErrors>({})
  const [general, setGeneral] = useState<string | null>(null)
  const [conflict, setConflict] = useState(false)
  const [tab, setTab] = useState('detail')
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const dirty = editable && JSON.stringify(values) !== JSON.stringify(initial)
  const requestClose = () => (dirty ? setConfirmDiscard(true) : onClose())

  const change = (next: AssetFormValues) => {
    setValues(next)
    setGeneral(null)
  }

  const submit = () => {
    const own = validateAsset(values)
    setErrors(own)
    setGeneral(null)
    if (Object.keys(own).length > 0) return
    // A service ticked here and removed meanwhile has no checkbox left to untick: leave it out. An id the asset already
    // had stays, even without a checkbox yet (a colleague may have just created and linked it); the server checks it.
    const kept = (id: string) => base?.serviceIds.includes(id) || services.some((x) => x.id === id)
    const sent = { ...values, serviceIds: values.serviceIds.filter(kept) }
    save.mutate({ id: base?.id, body: base ? toUpdate(sent, base.version) : toInput(sent) }, {
      onSuccess: (saved) => {
        toast.show(mode === 'new' ? `Ativo "${saved.name}" registado` : 'Alterações guardadas')
        onClose()
      },
      onError: (error) => {
        if (error instanceof ApiError && error.status === 409) {
          setConflict(true)
          return
        }
        // A missing service is a 422 on `serviceIds`: read the services again and untick the ones that are gone.
        if (fieldErrors(error).serviceIds) {
          void servicesRemoved()
          return
        }
        const server = serverErrors(error)
        setErrors(server.fields)
        setGeneral(server.general)
      },
    })
  }

  const servicesRemoved = async () => {
    const removed = 'Um dos serviços escolhidos foi removido entretanto. Verifique a lista e guarde de novo.'
    try {
      await client.refetchQueries({ queryKey: ASSET_KEYS.services }, { throwOnError: true })
    } catch {
      setErrors({ serviceIds: removed })
      return
    }
    const existing = client.getQueryData<CriticalService[]>([...ASSET_KEYS.services, 'all']) ?? []
    setValues((v) => ({ ...v, serviceIds: v.serviceIds.filter((id) => existing.some((x) => x.id === id)) }))
    setErrors({ serviceIds: removed })
  }

  /**
   * Reads the asset and the services again and puts the saved version in the form, replacing what was typed. If the
   * reading fails, nothing is replaced: the form and the conflict stay, and the person can try again.
   */
  const reload = async () => {
    if (!base) return
    try {
      await Promise.all([
        client.refetchQueries({ queryKey: ASSET_KEYS.assets }, { throwOnError: true }),
        client.refetchQueries({ queryKey: ASSET_KEYS.services }, { throwOnError: true }),
      ])
    } catch {
      setGeneral('Não foi possível recarregar o ativo. Tente de novo.')
      return
    }
    const latest = client.getQueryData<Asset[]>([...ASSET_KEYS.assets, 'all'])?.find((a) => a.id === base.id)
    if (!latest) {
      toast.show('Este ativo já não existe.', 'info')
      onClose()
      return
    }
    const fresh = valuesFromAsset(latest)
    setBase(latest)
    setInitial(fresh)
    setValues(fresh)
    setErrors({})
    setGeneral(null)
    setConflict(false)
  }

  const doRemove = () => {
    if (!asset) return
    // mutateAsync: closing the drawer unmounts it, and mutate() callbacks would be dropped.
    remove.mutateAsync(asset.id)
      .then(() => {
        toast.show(`"${asset.name}" removido`, 'info')
        onClose()
      })
      .catch((e: unknown) => {
        setConfirmRemove(false)
        toast.show(errorMessage(e), 'error')
      })
  }

  const dialogs = (
    <>
      <DiscardDialog open={confirmDiscard} what={mode === 'new' ? 'o novo ativo' : 'as alterações'}
        onKeep={() => setConfirmDiscard(false)} onDiscard={() => { setConfirmDiscard(false); onClose() }} />
      <Modal open={confirmRemove} onOpenChange={(o) => !o && setConfirmRemove(false)} title="Remover este ativo?"
        description="Sai do inventário e da Lista de Ativos. Os riscos registados sobre ele ficam sem ativo."
        footer={(
          <>
            <Button variant="secondary" onClick={() => setConfirmRemove(false)}>Cancelar</Button>
            <Button variant="danger" loading={remove.isPending} onClick={doRemove}>Remover</Button>
          </>
        )} />
    </>
  )

  const form = (
    <FormShell id={FORM_ID} onSubmit={submit}>
      {conflict && (
        <Note className="mb-4">
          <span className="flex flex-col items-start gap-2">
            <span>Alguém alterou este ativo entretanto.</span>
            <span>Ao recarregar, o que escreveu aqui é substituído pelo que está guardado.</span>
            <Button variant="secondary" size="sm" onClick={() => void reload()}>Recarregar o ativo</Button>
          </span>
        </Note>
      )}
      {general && <Note className="mb-4">{general}</Note>}
      <AssetFields id="asset" values={values} onChange={change} services={services} errors={errors} />
    </FormShell>
  )

  if (mode === 'new') {
    return (
      <>
        {dialogs}
        <Drawer open onOpenChange={(o) => !o && requestClose()} eyebrow="Inventário de ativos" title="Adicionar ativo"
          description="Registe um sistema, equipamento ou serviço de que a empresa depende."
          footer={<><Button variant="secondary" onClick={requestClose}>Cancelar</Button><Button type="submit" form={FORM_ID} loading={save.isPending}>Guardar ativo</Button></>}>
          {form}
        </Drawer>
      </>
    )
  }
  if (!asset || !base) return null

  const tabs: TabDef[] = [{ value: 'detail', label: 'Detalhe', content: editable ? form : <ReadOnlyDetail asset={asset} services={services} /> }]
  if (risks) {
    tabs.push({
      value: 'risks', label: 'Riscos', count: risks.filter((r) => r.assetId === asset.id).length,
      content: <AssetRisks assetId={asset.id} risks={risks} area={area} orgSlug={organization?.slug ?? ''} canRegister={can('risk', 'edit')} />,
    })
  }
  if (can('audit')) tabs.push({ value: 'history', label: 'Histórico', content: <AssetHistory assetId={asset.id} /> })

  return (
    <>
      {dialogs}
      <Drawer open onOpenChange={(o) => !o && requestClose()} eyebrow={`${ASSET_TYPE_LABEL[asset.type]} · ${serviceNames(asset, services)}`}
        title={asset.name} chip={<CriticalityBadge level={asset.criticality} />}
        footer={editable ? (
          tab === 'detail'
            ? (
                <>
                  {can('asset', 'delete') && <Button variant="ghost" className="mr-auto max-sm:mr-0" onClick={() => setConfirmRemove(true)}>Remover</Button>}
                  <Button variant="secondary" onClick={requestClose}>Cancelar</Button>
                  <Button type="submit" form={FORM_ID} loading={save.isPending} disabled={conflict}>Guardar alterações</Button>
                </>
              )
            // The form is not mounted on the other tabs, so there is nothing to save from there.
            : <Button variant="secondary" onClick={requestClose}>Fechar</Button>
        ) : undefined}>
        <Tabs tabs={tabs} value={tab} onValueChange={setTab} />
      </Drawer>
    </>
  )
}

function ReadOnlyDetail({ asset, services }: { asset: Asset; services: CriticalService[] }) {
  const rows: Array<[string, string]> = [
    ['Tipo', ASSET_TYPE_LABEL[asset.type]],
    ['Serviço crítico', serviceNames(asset, services)],
    ['Responsável', asset.owner],
    ['Descrição', asset.description ?? '—'],
    ...(asset.nextReviewOn
      ? [['Próxima revisão', `${shortDate(asset.nextReviewOn)}${isReviewOverdue(asset) ? ' · Revisão atrasada' : ''}`] as [string, string]]
      : []),
  ]
  return (
    <dl className="grid grid-cols-[140px_1fr] gap-x-4 gap-y-3 text-[0.9375rem]">
      {rows.map(([k, v]) => <div key={k} className="contents"><dt className="text-ink-soft">{k}</dt><dd className="font-semibold">{v}</dd></div>)}
    </dl>
  )
}
