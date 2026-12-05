import { CriticalityBadge, Eyebrow, RiskBadge } from '@alinha/ui'
import type { Risk } from '../risks/types'
import { ASSET_TYPE_LABEL, type Asset, type CriticalService } from './types'

interface Props {
  assets: Asset[]
  services: CriticalService[]
  /** The highest risk level of an asset, when the reader can see risks. */
  topRisk?: (assetId: string) => Risk['level'] | null
  onOpen: (asset: Asset) => void
}

/**
 * "Por serviço" (prototype `ServiceMap`): which assets keep each critical service running. An asset that supports
 * several services shows under each; the ones that support none, under "Sem serviço crítico". No dependency links:
 * the backend has no asset dependencies yet.
 */
export function ServiceMap({ assets, services, topRisk, onOpen }: Props) {
  const groups = [
    ...services.map((s) => ({ id: s.id, name: s.name, criticality: s.criticality as CriticalService['criticality'] | null, items: assets.filter((a) => a.serviceIds.includes(s.id)) })),
    { id: 'none', name: 'Sem serviço crítico', criticality: null, items: assets.filter((a) => a.serviceIds.length === 0) },
  ].filter((g) => g.items.length > 0)

  return (
    <div className="flex flex-col gap-4">
      <p className="text-[0.8125rem] text-ink-soft">Cada coluna é um serviço crítico, com os ativos de que depende para funcionar.</p>
      {groups.length === 0 && <p className="px-5 py-8 text-center text-sm text-ink-soft">Nenhum ativo corresponde aos filtros.</p>}
      <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-4">
        {groups.map((g) => (
          <section key={g.id} aria-label={g.name} className="flex flex-col gap-2.5 rounded-[16px] border border-line-soft bg-paper-soft p-4">
            <header className="flex items-start justify-between gap-2">
              <div>
                <Eyebrow>{g.criticality ? 'Serviço crítico' : 'Outros'}</Eyebrow>
                <h3 className="mt-0.5 text-[0.9375rem] font-extrabold">{g.name}</h3>
              </div>
              {g.criticality && <CriticalityBadge level={g.criticality} />}
            </header>
            <p className="text-[0.75rem] text-muted">{g.items.length} {g.items.length === 1 ? 'ativo' : 'ativos'}</p>
            <ul className="flex flex-col gap-2">
              {g.items.map((a) => {
                const top = topRisk?.(a.id) ?? null
                return (
                  <li key={a.id}>
                    <button type="button" onClick={() => onOpen(a)} className="w-full rounded-[12px] border border-line-soft bg-paper px-3.5 py-2.5 text-left transition-colors hover:border-line">
                      <span className="flex items-start justify-between gap-2">
                        <span className="text-[0.9375rem] font-bold">{a.name}</span>
                        <CriticalityBadge level={a.criticality} />
                      </span>
                      <span className="mt-0.5 block text-[0.75rem] text-ink-soft">{ASSET_TYPE_LABEL[a.type]}</span>
                      {top && <span className="mt-1.5 block"><RiskBadge level={top} prefix="Risco " /></span>}
                    </button>
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </div>
    </div>
  )
}
