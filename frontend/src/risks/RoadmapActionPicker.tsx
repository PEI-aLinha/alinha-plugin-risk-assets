import { useState } from 'react'
import { Plus } from 'lucide-react'
import { errorMessage } from '@alinha/plugin-sdk'
import { Button, Checkbox, Field, TextInput } from '@alinha/ui'
import { useRoadmap } from './queries'
import { orderForPicker, isSuggested } from './suggestions'
import type { AssetType, RoadmapAction } from './types'

const PROPOSAL_MIN = 5
const PROPOSAL_MAX = 1000

/** Shown for a linked action that is not in the current roadmap (a newer assessment planned a new one). */
export const OLDER_ROADMAP_ACTION = 'Ação de um roadmap anterior'

const dateFormat = new Intl.DateTimeFormat('pt-PT', { day: 'numeric', month: 'short', year: 'numeric' })

export function actionMeta(a: RoadmapAction, suggested = false): string {
  const due = a.dueOn ? `até ${dateFormat.format(new Date(`${a.dueOn}T00:00:00`))}` : 'sem prazo'
  return [`prioridade base #${a.baseRank}`, a.controlId, due, suggested ? 'sugerida para este ativo' : null]
    .filter(Boolean)
    .join(' · ')
}

interface Props {
  value: string[]
  onChange: (ids: string[]) => void
  /** Titles of new actions, created in the roadmap only when the risk is saved. */
  proposed: string[]
  onProposedChange: (titles: string[]) => void
  assetType: AssetType | null | undefined
  error?: string
}

/**
 * The roadmap actions that mitigate a risk (US36): the assessment plugin's roadmap, read over HTTP. Suggested actions
 * for the asset's type come first. A consultant can also propose a new action: it goes to the end of the roadmap when
 * the risk is saved, never before (cancelling the form leaves the roadmap as it was).
 */
export function RoadmapActionPicker({ value, onChange, proposed, onProposedChange, assetType, error }: Props) {
  const roadmap = useRoadmap()
  const actions = roadmap.data?.actions ?? []
  const ordered = orderForPicker(actions, assetType)
  const older = value.filter((id) => !actions.some((a) => a.id === id))
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id])

  return (
    <fieldset className="grid gap-2.5" aria-describedby={error ? 'roadmap-actions-error' : undefined} aria-invalid={!!error}>
      <legend className="mb-1 text-[0.875rem] font-semibold text-ink">Ações do roadmap que mitigam este risco</legend>
      {roadmap.isPending && roadmap.fetchStatus !== 'idle' && <p className="text-sm text-ink-soft">A carregar o roadmap…</p>}
      {roadmap.error && <p className="text-sm text-danger">{errorMessage(roadmap.error)}</p>}
      {roadmap.data === null && (
        <p className="text-sm text-ink-soft">
          Ainda não há roadmap para esta organização. Submeta a avaliação para poder mitigar.
        </p>
      )}
      {roadmap.data && (
        <ul className="grid max-h-72 gap-2 overflow-y-auto pr-1">
          {ordered.map((a) => (
            <li key={a.id} className="rounded-[10px] border border-line-soft px-3 py-2.5">
              <Checkbox checked={value.includes(a.id)} onChange={() => toggle(a.id)}
                label={a.title} hint={actionMeta(a, isSuggested(a, assetType))} />
            </li>
          ))}
          {older.map((id) => (
            <li key={id} className="rounded-[10px] border border-dashed border-line-soft px-3 py-2.5">
              <Checkbox checked onChange={() => toggle(id)} label={OLDER_ROADMAP_ACTION}
                hint="Desmarque para a desligar deste risco." />
            </li>
          ))}
          {proposed.map((title) => (
            <li key={title} className="rounded-[10px] border border-dashed border-brand/40 px-3 py-2.5">
              <Checkbox checked onChange={() => onProposedChange(proposed.filter((t) => t !== title))} label={title}
                hint="Nova ação: entra no roadmap quando guardar o risco. Desmarque para a retirar." />
            </li>
          ))}
        </ul>
      )}
      {roadmap.data && (
        <ProposeAction taken={proposed} onPropose={(title) => onProposedChange([...proposed, title])} />
      )}
      {error && <p id="roadmap-actions-error" className="text-sm font-medium text-danger">{error}</p>}
    </fieldset>
  )
}

function ProposeAction({ taken, onPropose }: { taken: string[]; onPropose: (title: string) => void }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [error, setError] = useState<string>()

  const close = () => {
    setOpen(false)
    setText('')
    setError(undefined)
  }

  const submit = () => {
    const title = text.trim()
    if (title.length < PROPOSAL_MIN) {
      setError('Descreva a ação em poucas palavras.')
      return
    }
    if (taken.some((t) => t.toLowerCase() === title.toLowerCase())) {
      setError('Já propôs esta ação.')
      return
    }
    onPropose(title)
    close()
  }

  if (!open) {
    return (
      <div>
        <Button variant="ghost" size="sm" icon={<Plus aria-hidden className="size-4" />} onClick={() => setOpen(true)}>
          Propor nova ação
        </Button>
      </div>
    )
  }
  return (
    <div className="grid gap-2.5 rounded-[12px] border border-line-soft bg-paper-soft p-3.5">
      <Field label="Nova ação para o roadmap" hint="Entra no fim do roadmap e sobe quando ficar ligada a riscos: primeiro os altos." error={error}>
        {(p) => (
          <TextInput id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} maxLength={PROPOSAL_MAX} autoFocus
            placeholder="Ex.: Isolar as cópias de segurança da rede (offline)" value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                submit()
              }
            }} />
        )}
      </Field>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={close}>Cancelar</Button>
        <Button size="sm" onClick={submit}>Propor ação</Button>
      </div>
    </div>
  )
}
