import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Trash2, X } from 'lucide-react'
import { useHost } from '@alinha/plugin-sdk'
import { Button, Modal, Select, useToast } from '@alinha/ui'
import { toUpdate, valuesFromAsset, type AssetFormValues } from './assetFormModel'
import { ASSET_KEYS, CRITICALITY_OPTIONS, type Asset, type Criticality } from './types'

const plural = (n: number) => (n === 1 ? 'ativo' : 'ativos')

interface Props {
  /** The selected assets, as read (each keeps its own version and services). */
  selected: Asset[]
  /** The owners already in the inventory: the owner is free text, so the bar offers the names in use. */
  owners: string[]
  /** Called with the ids that failed (empty when all went through): they stay selected. */
  onDone: (failed: string[]) => void
}

/**
 * Bulk actions on the selected assets (prototype `BulkBar`). The API has no bulk endpoint, so each asset is sent on
 * its own, with its own version: a failure (someone else's change) leaves that asset selected and says how many.
 */
export function BulkBar({ selected, owners, onDone }: Props) {
  const { api, can } = useHost()
  const client = useQueryClient()
  const toast = useToast()
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const n = selected.length

  /** [verb] is the participle, singular and plural, agreeing with how many failed. */
  const run = async (write: (a: Asset) => Promise<unknown>, success: string, verb: [string, string]) => {
    setBusy(true)
    const results = await Promise.allSettled(selected.map(write))
    const failed = selected.filter((_, i) => results[i].status === 'rejected').map((a) => a.id)
    await client.invalidateQueries({ queryKey: ASSET_KEYS.assets })
    setBusy(false)
    setConfirm(false)
    if (failed.length === 0) toast.show(success)
    else toast.show(`${failed.length} de ${n} ${plural(n)} não ${failed.length === 1 ? `foi ${verb[0]}` : `foram ${verb[1]}`}. Tente de novo.`, 'error')
    onDone(failed)
  }

  const change = (patch: Partial<AssetFormValues>, success: string) => run(
    (a) => api(`/risk-assets/assets/${a.id}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(toUpdate({ ...valuesFromAsset(a), ...patch }, a.version)),
    }),
    success, ['alterado', 'alterados'],
  )

  return (
    <div role="region" aria-label="Ações em massa" className="sticky top-2 z-20 flex flex-wrap items-center gap-3 rounded-[14px] bg-brand-deep px-4 py-3 text-white shadow-[0_12px_32px_rgb(var(--shadow-rgb)/0.25)] animate-pop-in max-md:top-16">
      <span className="text-[0.9375rem] font-bold">{n} {n === 1 ? 'ativo selecionado' : 'ativos selecionados'}</span>
      <div className="w-[170px]">
        <Select size="sm" ariaLabel="Mudar criticidade" value="" placeholder="Mudar criticidade" disabled={busy}
          onChange={(v) => void change({ criticality: v as Criticality }, `Criticidade alterada em ${n} ${plural(n)}`)}
          options={CRITICALITY_OPTIONS} />
      </div>
      {owners.length > 0 && (
        <div className="w-[180px]">
          <Select size="sm" ariaLabel="Mudar responsável" value="" placeholder="Mudar responsável" disabled={busy}
            onChange={(v) => void change({ owner: v }, `Responsável alterado em ${n} ${plural(n)}`)}
            options={owners.map((o) => ({ value: o, label: o }))} />
        </div>
      )}
      <div className="ml-auto flex items-center gap-2">
        {can('asset', 'delete') && (
          <Button size="sm" variant="inverse" icon={<Trash2 className="size-4" aria-hidden />} disabled={busy} onClick={() => setConfirm(true)}>Remover</Button>
        )}
        <button type="button" onClick={() => onDone([])} aria-label="Limpar seleção" className="rounded-full p-1.5 text-brand-soft hover:bg-brand"><X className="size-4" aria-hidden /></button>
      </div>
      {/* A dialog, not a second button in the same place: a double click cannot confirm, and the selection cannot
          change while it is open. There is no restore. */}
      <Modal open={confirm} onOpenChange={(o) => !o && !busy && setConfirm(false)}
        title={n === 1 ? 'Remover 1 ativo?' : `Remover ${n} ativos?`}
        description={`${n === 1 ? 'Sai' : 'Saem'} do inventário e da Lista de Ativos, e não ${n === 1 ? 'pode' : 'podem'} ser recuperado${n === 1 ? '' : 's'}. Os riscos registados sobre ${n === 1 ? 'ele' : 'eles'} ficam sem ativo.`}
        footer={(
          <>
            <Button variant="secondary" disabled={busy} onClick={() => setConfirm(false)}>Cancelar</Button>
            <Button variant="danger" loading={busy}
              onClick={() => void run((a) => api(`/risk-assets/assets/${a.id}`, { method: 'DELETE' }), `${n} ${plural(n)} ${n === 1 ? 'removido' : 'removidos'}`, ['removido', 'removidos'])}>
              {n === 1 ? 'Remover 1 ativo' : `Remover ${n} ativos`}
            </Button>
          </>
        )} />
    </div>
  )
}
