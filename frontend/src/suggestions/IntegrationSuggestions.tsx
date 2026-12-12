import type { components } from '@alinha/api-client'
import { useHost } from '@alinha/plugin-sdk'
import { Badge, Button, Card, Eyebrow } from '@alinha/ui'
import { useDecideSuggestion, useSuggestions } from './queries'

export type Suggestion = components['schemas']['IntegrationSuggestion']

const PROVIDER_LABEL: Record<string, string> = {
  'code-repository': 'Repositório de código',
  'external-surface': 'Presença na internet',
  organization: 'Perfil da organização',
}

/**
 * What the integrations noticed (alinha#17): assets and risks that are only proposed. Nothing enters the inventory or
 * the register until a person accepts it. Hidden when there is nothing to decide or the reader may not decide.
 */
export function IntegrationSuggestions({ kind }: { kind: Suggestion['kind'] }) {
  const { can } = useHost()
  const suggestions = useSuggestions()
  const decide = useDecideSuggestion()
  const allowed = kind === 'asset' ? can('asset', 'create') : can('risk', 'edit')
  const items = (suggestions.data ?? []).filter((s) => s.kind === kind)
  if (!allowed || items.length === 0) return null

  return (
    <Card className="mb-6 p-5">
      <Eyebrow as="h2">Sugestões a partir das integrações</Eyebrow>
      <p className="mt-1 text-[0.8125rem] text-muted">
        Encontrámos isto nas ligações da organização ou com base no seu setor e dimensão. Só entra no registo se o aceitar.
      </p>
      <ul className="mt-3 divide-y divide-line-soft">
        {items.map((item) => (
          <li key={item.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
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
      {decide.isError && (
        <p role="alert" className="mt-2 text-[0.8125rem] font-semibold text-danger">
          Não foi possível concluir. {decide.error.message}
        </p>
      )}
    </Card>
  )
}
