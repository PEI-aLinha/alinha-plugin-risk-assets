import { useState } from 'react'
import type { components } from '@alinha/api-client'
import { useHost } from '@alinha/plugin-sdk'
import { Badge, Button, Card, Checkbox, Eyebrow, Pager, usePaged, usePaneMode } from '@alinha/ui'
import { useDecideMany, useDecideSuggestion, useSuggestions } from './queries'

export type Suggestion = components['schemas']['IntegrationSuggestion']

const PROVIDER_LABEL: Record<string, string> = {
  'code-repository': 'Repositório de código',
  'external-surface': 'Presença na internet',
  organization: 'Perfil da organização',
}

const SUGGESTIONS_PER_PAGE = 8

/**
 * What the integrations noticed (alinha#17): assets and risks that are only proposed. Nothing enters the inventory or
 * the register until a person accepts it. Hidden when there is nothing to decide or the reader may not decide.
 */
export function IntegrationSuggestions({ kind }: { kind: Suggestion['kind'] }) {
  const { can } = useHost()
  const suggestions = useSuggestions()
  const decide = useDecideSuggestion()
  const allowed = kind === 'asset' ? can('asset', 'create') : can('risk', 'edit')
  const decideMany = useDecideMany()
  const items = (suggestions.data ?? []).filter((s) => s.kind === kind)
  const paged = usePaged(items, SUGGESTIONS_PER_PAGE)
  const [selected, setSelected] = useState<string[]>([])
  const inPane = usePaneMode()
  if (!allowed || items.length === 0) return null

  // Only what is still proposed can stay selected: an accepted or ignored one is gone from the list.
  const chosen = items.filter((s) => selected.includes(s.id))
  const several = items.length > 1
  const toggle = (id: string) => setSelected(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id])
  const allSelected = chosen.length === items.length
  const decideAll = (action: 'accept' | 'dismiss') =>
    decideMany.mutate({ suggestions: chosen, action }, { onSuccess: (result) => setSelected(result.failed) })
  const failed = decideMany.data?.failed.length ?? 0

  const block = (
    <Card className={inPane ? 'p-3' : 'mb-6 p-5'}>
      <Eyebrow as="h2">Sugestões a partir das integrações</Eyebrow>
      <p className="mt-1 text-[0.8125rem] text-muted">
        Encontrámos isto nas ligações da organização ou com base no seu setor e dimensão. Só entra no registo se o aceitar.
      </p>
      {several && (
        <div className="mt-3 flex flex-wrap items-center gap-3 border-b border-line-soft pb-3">
          <Checkbox label="Selecionar todas" checked={allSelected}
            onChange={() => setSelected(allSelected ? [] : items.map((s) => s.id))} />
          {chosen.length > 0 && (
            <>
              <Button disabled={decideMany.isPending} loading={decideMany.isPending} onClick={() => decideAll('accept')}>
                Aceitar selecionadas ({chosen.length})
              </Button>
              <Button variant="link" disabled={decideMany.isPending} onClick={() => decideAll('dismiss')}>
                Ignorar selecionadas ({chosen.length})
              </Button>
            </>
          )}
        </div>
      )}
      <ul className="mt-3 divide-y divide-line-soft">
        {paged.shown.map((item) => (
          <li key={item.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
            {several && (
              <input type="checkbox" className="mt-1 size-4 cursor-pointer rounded accent-[var(--color-brand)]"
                aria-label={`Selecionar ${item.title}`} checked={selected.includes(item.id)} onChange={() => toggle(item.id)} />
            )}
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-ink">{item.title}</p>
              {(item.threat ?? item.detail) && <p className="text-[0.8125rem] text-ink-soft">{item.threat ?? item.detail}</p>}
              <Badge tone="outline" className="mt-1">{PROVIDER_LABEL[item.source.provider] ?? item.source.provider}</Badge>
            </div>
            <div className="flex gap-2">
              <Button disabled={decide.isPending} onClick={() => decide.mutate({ suggestion: item, action: 'accept' })}>Aceitar</Button>
              <Button variant="link" disabled={decide.isPending} onClick={() => decide.mutate({ suggestion: item, action: 'dismiss' })}>
                Ignorar
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <Pager page={paged.page} pageSize={SUGGESTIONS_PER_PAGE} total={paged.total} onPage={paged.setPage} className="px-0" />
      {failed > 0 && (
        <p role="alert" className="mt-2 text-[0.8125rem] font-semibold text-danger">
          Não foi possível decidir {failed} de {failed + (decideMany.data?.done.length ?? 0)}. Ficam selecionadas para tentar de novo
          (um risco só pode ser aceite depois do seu ativo).
        </p>
      )}
      {decide.isError && (
        <p role="alert" className="mt-2 text-[0.8125rem] font-semibold text-danger">
          Não foi possível concluir. {decide.error.message}
        </p>
      )}
    </Card>
  )
  if (!inPane) return block
  // The assistant's pane: one compact row, the block only on request.
  return (
    <details className="mb-3 rounded-[12px] border border-line-soft bg-paper">
      <summary className="flex cursor-pointer items-center justify-between gap-3 px-3 py-2 text-[0.9375rem] marker:content-none [&::-webkit-details-marker]:hidden">
        <span>{items.length} {items.length === 1 ? 'sugestão' : 'sugestões'} das integrações</span>
        <span className="font-semibold text-brand">Rever</span>
      </summary>
      <div className="p-2">{block}</div>
    </details>
  )
}
