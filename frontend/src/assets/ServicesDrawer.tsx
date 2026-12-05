import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Pencil, Trash2 } from 'lucide-react'
import { ApiError, errorMessage, fieldErrors, useHost } from '@alinha/plugin-sdk'
import { Avatar, Button, CriticalityBadge, Drawer, Field, Modal, Note, Segmented, TextInput, initialsOf, useToast } from '@alinha/ui'
import { useDeleteService, useSaveService } from './queries'
import { ASSET_KEYS, CRITICALITY_OPTIONS, type Asset, type Criticality, type CriticalService } from './types'

type Errors = { name?: string; owner?: string; general?: string; conflict?: boolean }

/** The backend answers 409 for two reasons: a name already in use, or a stale version. */
function serverErrors(error: unknown): Errors {
  if (error instanceof ApiError && error.status === 409) {
    if (error.problem?.code === 'SERVICE_NAME_TAKEN') return { name: error.problem.detail ?? 'Já existe um serviço com este nome.' }
    return { conflict: true }
  }
  const fields = fieldErrors(error)
  const out: Errors = { name: fields.name, owner: fields.owner }
  if (!out.name && !out.owner) out.general = Object.values(fields)[0] ?? errorMessage(error)
  return out
}

/**
 * The critical services (RF35, prototype `ServicesDrawer`): list, add, edit and remove. The owner is free text, as
 * in the contract. Removing a service unlinks it from its assets, so it asks first.
 */
export function ServicesDrawer({ services, assets, onClose }: { services: CriticalService[]; assets: Asset[]; onClose: () => void }) {
  const { can } = useHost()
  const toast = useToast()
  const client = useQueryClient()
  const save = useSaveService()
  const remove = useDeleteService()
  const [editing, setEditing] = useState<CriticalService | 'new' | null>(null)
  const [removing, setRemoving] = useState<CriticalService | null>(null)
  const [name, setName] = useState('')
  const [owner, setOwner] = useState('')
  const [criticality, setCriticality] = useState<Criticality>('high')
  const [errors, setErrors] = useState<Errors>({})
  const editable = can('critical-service', 'edit')

  const start = (s: CriticalService | 'new') => {
    setEditing(s)
    setName(s === 'new' ? '' : s.name)
    setOwner(s === 'new' ? '' : s.owner)
    setCriticality(s === 'new' ? 'high' : s.criticality)
    setErrors({})
  }

  const submit = () => {
    const own: Errors = {
      name: name.trim().length < 2 ? 'Indique o nome do serviço.' : undefined,
      owner: owner.trim() ? undefined : 'Indique quem responde por este serviço.',
    }
    setErrors(own)
    if (own.name || own.owner || !editing) return
    const input = { name: name.trim(), owner: owner.trim(), criticality, description: editing === 'new' ? null : editing.description }
    save.mutate(editing === 'new' ? { body: input } : { id: editing.id, body: { ...input, version: editing.version } }, {
      onSuccess: () => { toast.show('Serviço crítico guardado'); setEditing(null) },
      onError: (e) => setErrors(serverErrors(e)),
    })
  }

  /**
   * Reads the services again and puts the saved one in the form, replacing what was typed. If the reading fails,
   * nothing is replaced: the form and the conflict stay, and the person can try again.
   */
  const reload = async () => {
    if (!editing || editing === 'new') return
    try {
      await client.refetchQueries({ queryKey: ASSET_KEYS.services }, { throwOnError: true })
    } catch {
      setErrors({ conflict: true, general: 'Não foi possível recarregar o serviço. Tente de novo.' })
      return
    }
    const latest = client.getQueryData<CriticalService[]>([...ASSET_KEYS.services, 'all'])?.find((x) => x.id === editing.id)
    if (latest) start(latest)
    else {
      toast.show('Este serviço já não existe.', 'info')
      setEditing(null)
    }
  }

  const doRemove = () => {
    if (!removing) return
    remove.mutate(removing.id, {
      onSuccess: () => { toast.show('Serviço removido'); setRemoving(null) },
      onError: (e) => { toast.show(errorMessage(e), 'error'); setRemoving(null) },
    })
  }

  const count = (id: string) => assets.filter((a) => a.serviceIds.includes(id)).length

  return (
    <>
      <Modal open={!!removing} onOpenChange={(o) => !o && setRemoving(null)} title="Remover este serviço?"
        description="Os ativos que o suportam deixam de estar ligados a ele. Os ativos ficam no inventário."
        footer={(
          <>
            <Button variant="secondary" onClick={() => setRemoving(null)}>Cancelar</Button>
            <Button variant="danger" loading={remove.isPending} onClick={doRemove}>Remover</Button>
          </>
        )} />
      <Drawer open onOpenChange={(o) => !o && onClose()} eyebrow="Inventário de ativos" title="Serviços críticos"
        description="Os serviços sem os quais a empresa não funciona. Cada ativo indica que serviço suporta.">
        <div className="flex flex-col gap-3">
          {services.length === 0 && <p className="text-[0.875rem] text-ink-soft">Ainda não há serviços críticos definidos.</p>}
          {services.length > 0 && (
            <ul className="flex flex-col gap-3">
              {services.map((s) => (
                <li key={s.id} aria-label={s.name} className="flex items-center gap-3 rounded-[14px] border border-line-soft px-4 py-3.5">
                  <div className="min-w-0 flex-1">
                    <p className="font-bold">{s.name}</p>
                    <p className="text-[0.8125rem] text-ink-soft">{count(s.id)} {count(s.id) === 1 ? 'ativo' : 'ativos'}</p>
                    <span className="mt-1.5 flex items-center gap-2 text-[0.875rem]">
                      <Avatar initials={initialsOf(s.owner)} size={24} /><span className="truncate">{s.owner}</span>
                    </span>
                  </div>
                  <CriticalityBadge level={s.criticality} />
                  {editable && (
                    <>
                      <Button variant="ghost" size="sm" aria-label={`Editar ${s.name}`} onClick={() => start(s)}><Pencil className="size-4" aria-hidden /></Button>
                      {can('critical-service', 'delete') && (
                        <Button variant="ghost" size="sm" aria-label={`Remover ${s.name}`} onClick={() => setRemoving(s)}><Trash2 className="size-4" aria-hidden /></Button>
                      )}
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
          {can('critical-service', 'create') && !editing && (
            <Button variant="secondary" className="self-start" onClick={() => start('new')}>+ Novo serviço crítico</Button>
          )}
          {editing && (
            <form noValidate onSubmit={(e) => { e.preventDefault(); submit() }} className="mt-2 flex flex-col gap-4 rounded-[14px] bg-paper-soft p-4">
              {errors.conflict && (
                <Note>
                  <span className="flex flex-col items-start gap-2">
                    <span>Alguém alterou este serviço entretanto.</span>
                    <span>Ao recarregar, o que escreveu aqui é substituído pelo que está guardado.</span>
                    <Button variant="secondary" size="sm" onClick={() => void reload()}>Recarregar o serviço</Button>
                  </span>
                </Note>
              )}
              {errors.general && <Note>{errors.general}</Note>}
              <Field label="Nome do serviço" error={errors.name}>
                {(p) => <TextInput id={p.id} invalid={p.invalid} aria-describedby={p.describedBy} aria-required={p.required} value={name} onChange={(e) => setName(e.target.value)} autoFocus />}
              </Field>
              <Field label="Responsável" error={errors.owner} hint="Quem responde pelo serviço na empresa.">
                {(p) => <TextInput id={p.id} invalid={p.invalid} aria-describedby={p.describedBy} aria-required={p.required} value={owner} onChange={(e) => setOwner(e.target.value)} autoComplete="off" />}
              </Field>
              <div className="flex flex-col gap-2">
                <p className="text-[0.8125rem] font-semibold text-ink-soft">Criticidade</p>
                <Segmented ariaLabel="Criticidade do serviço" value={criticality} onChange={setCriticality} options={CRITICALITY_OPTIONS} />
              </div>
              <div className="flex justify-end gap-3">
                <Button variant="secondary" onClick={() => setEditing(null)}>Cancelar</Button>
                <Button type="submit" loading={save.isPending} disabled={errors.conflict}>Guardar serviço</Button>
              </div>
            </form>
          )}
          {!editable && <Note>Só o Responsável designado altera os serviços críticos.</Note>}
        </div>
      </Drawer>
    </>
  )
}
