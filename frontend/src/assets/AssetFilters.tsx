import { useState } from 'react'
import { ListFilter, Search, X } from 'lucide-react'
import { Button, Select, cn, controlClass } from '@alinha/ui'
import { ALL, NO_SERVICE, isFiltering, type AssetFilterState } from './filterState'
import { ASSET_TYPE_LABEL, CRITICALITY_OPTIONS, type Asset, type CriticalService } from './types'

interface Props {
  value: AssetFilterState
  onChange: (next: Partial<AssetFilterState>) => void
  onClear: () => void
  assets: Asset[]
  services: CriticalService[]
  shown: number
}

/** Below this many assets the selects stay behind a "Filtros" button: search is enough for a short list. */
const INLINE_FILTERS_FROM = 10

/** Search and filters of the inventory, as in the prototype (the owner filter is gone: the owner is free text). */
export function AssetFilters({ value, onChange, onClear, assets, services, shown }: Props) {
  const types = [...new Set(assets.map((a) => a.type))]
  const filtering = isFiltering(value)
  const [expanded, setExpanded] = useState(false)
  const collapsible = assets.length < INLINE_FILTERS_FROM
  const selecting = value.type !== ALL || value.service !== ALL || value.criticality !== ALL
  const showSelects = !collapsible || expanded || selecting
  return (
    <div className="flex flex-wrap items-center gap-2.5" role="search" aria-label="Filtrar ativos">
      <label className="relative min-w-[220px] flex-1 max-md:basis-full">
        <span className="sr-only">Pesquisar ativos</span>
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
        <input type="search" value={value.q} onChange={(e) => onChange({ q: e.target.value })}
          placeholder="Pesquisar por nome, tipo ou serviço" className={cn(controlClass(false, 'sm'), '!pl-9 font-normal')} />
      </label>
      {collapsible && !selecting && (
        <Button variant="secondary" size="sm" icon={<ListFilter className="size-4" aria-hidden />} aria-expanded={showSelects}
          aria-controls="asset-filter-selects" onClick={() => setExpanded(!expanded)}>Filtros</Button>
      )}
      {showSelects && (
        <div id="asset-filter-selects" className="contents">
          <div className="w-[150px] max-md:flex-1">
            <Select size="sm" ariaLabel="Tipo" value={value.type} onChange={(v) => onChange({ type: v })}
              options={[{ value: ALL, label: 'Todos os tipos' }, ...types.map((t) => ({ value: t, label: ASSET_TYPE_LABEL[t] }))]} />
          </div>
          <div className="w-[175px] max-md:flex-1">
            <Select size="sm" ariaLabel="Serviço crítico" value={value.service} onChange={(v) => onChange({ service: v })}
              options={[
                { value: ALL, label: 'Todos os serviços' },
                ...services.map((s) => ({ value: s.id, label: s.name })),
                { value: NO_SERVICE, label: 'Sem serviço' },
              ]} />
          </div>
          <div className="w-[160px] max-md:flex-1">
            <Select size="sm" ariaLabel="Criticidade" value={value.criticality} onChange={(v) => onChange({ criticality: v })}
              options={[{ value: ALL, label: 'Qualquer criticidade' }, ...CRITICALITY_OPTIONS]} />
          </div>
        </div>
      )}
      {filtering && (
        <div className="flex items-center gap-2 text-[0.8125rem] text-ink-soft" aria-live="polite">
          {shown} de {assets.length}
          <Button variant="ghost" size="sm" onClick={onClear} icon={<X className="size-3.5" aria-hidden />}>Limpar</Button>
        </div>
      )}
    </div>
  )
}
