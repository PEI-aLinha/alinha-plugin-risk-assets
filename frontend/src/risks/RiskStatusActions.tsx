import { useState, type FormEvent } from 'react'
import { Archive, CheckCircle2, RotateCcw } from 'lucide-react'
import { errorMessage, fieldErrors } from '@alinha/plugin-sdk'
import { Button, Field, TextInput, useToast } from '@alinha/ui'
import { useChangeRiskStatus, type RiskStatusChange } from './queries'
import type { Risk } from './types'

/** Same bounds as the server (`RiskLifecycle.archivedReason`). */
export const ARCHIVED_REASON_MIN = 10
export const ARCHIVED_REASON_MAX = 500

/**
 * Closing the risk's life (prototype "RiskStatusActions"): treated when its actions are done, archived when it no
 * longer exists, or reopened. [onDone] gets the risk as saved, so the page can close the drawer.
 */
export function RiskStatusActions({ risk, onDone }: { risk: Risk; onDone: (saved: Risk) => void }) {
  const change = useChangeRiskStatus(risk.id)
  const toast = useToast()
  const [archiving, setArchiving] = useState(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string>()

  const run = (body: RiskStatusChange, message: string) =>
    change.mutate(body, {
      onSuccess: (saved) => {
        toast.show(message, 'success')
        onDone(saved)
      },
      onError: (e) => {
        const field = fieldErrors(e).reason
        if (field) setError(field)
        else toast.show(errorMessage(e), 'error')
      },
    })

  if (risk.status === 'treated' || risk.status === 'archived') {
    return (
      <div className="flex flex-col gap-2 rounded-[14px] bg-paper-soft p-4">
        <p className="text-[0.9375rem] font-bold text-ink">
          {risk.status === 'treated' ? 'Este risco está tratado.' : `Arquivado: ${risk.archivedReason ?? ''}`}
        </p>
        <p className="text-[0.8125rem] text-ink-soft">Se a situação mudou, reabra-o para voltar a avaliar.</p>
        <Button size="sm" variant="secondary" className="self-start" icon={<RotateCcw className="size-4" aria-hidden />}
          loading={change.isPending} onClick={() => run({ kind: 'reopen', version: risk.version }, 'Risco reaberto')}>
          Reabrir risco
        </Button>
      </div>
    )
  }

  const archive = (e: FormEvent) => {
    e.preventDefault()
    const trimmed = reason.trim()
    if (trimmed.length < ARCHIVED_REASON_MIN || trimmed.length > ARCHIVED_REASON_MAX) {
      setError(`Explique porque arquiva este risco, com ${ARCHIVED_REASON_MIN} a ${ARCHIVED_REASON_MAX} caracteres.`)
      return
    }
    run({ kind: 'archive', version: risk.version, reason: trimmed }, 'Risco arquivado')
  }

  return (
    <div className="flex flex-col gap-3 rounded-[14px] bg-paper-soft p-4">
      <p className="text-[0.9375rem] font-bold text-ink">Fechar o risco</p>
      <p className="text-[0.8125rem] text-ink-soft">
        Marque como tratado quando as ações ligadas estiverem feitas. Arquive se o risco deixou de existir (por exemplo,
        o equipamento foi abatido).
      </p>
      {archiving ? (
        <form noValidate className="flex flex-col gap-2" onSubmit={archive} aria-label="Arquivar o risco">
          <Field label="Motivo do arquivo" error={error}>
            {(p) => (
              <TextInput id={p.id} invalid={p.invalid} aria-describedby={p.describedBy} maxLength={ARCHIVED_REASON_MAX}
                value={reason} placeholder="Ex.: servidor desativado em novembro" autoFocus
                onChange={(e) => { setReason(e.target.value); setError(undefined) }} />
            )}
          </Field>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={() => setArchiving(false)}>Cancelar</Button>
            <Button size="sm" type="submit" loading={change.isPending}>Arquivar</Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" disabled={!risk.treatment} icon={<CheckCircle2 className="size-4" aria-hidden />}
            loading={change.isPending} onClick={() => run({ kind: 'treated', version: risk.version }, 'Risco marcado como tratado')}>
            Marcar como tratado
          </Button>
          <Button size="sm" variant="ghost" icon={<Archive className="size-4" aria-hidden />} onClick={() => setArchiving(true)}>
            Arquivar
          </Button>
        </div>
      )}
      {!risk.treatment && !archiving && (
        <p className="text-[0.8125rem] text-muted">Para marcar como tratado, escolha primeiro um tratamento.</p>
      )}
    </div>
  )
}
