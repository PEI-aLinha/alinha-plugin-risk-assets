import { useState } from 'react'
import { ListFilter, Search, X } from 'lucide-react'
import { Button, Select, cn, controlClass, usePaneMode } from '@alinha/ui'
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
  const inPane = usePaneMode()
  const types = [...new Set(assets.map((a) => a.type))]
  const filtering = isFiltering(value)
  const [expanded, setExpanded] = useState(false)
  const collapsible = assets.length < INLINE_FILTERS_FROM
  const selecting = value.type !== ALL || value.service !== ALL || value.criticality !== ALL
  const showSelects = !collapsible || expanded || selecting
  const selects = (
    <>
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
    </>
  )
  const clear = filtering && (
    <div className="flex items-center gap-2 text-[0.8125rem] text-ink-soft" aria-live="polite">
      {shown} de {assets.length}
      <Button variant="ghost" size="sm" onClick={onClear} icon={<X className="size-3.5" aria-hidden />}>Limpar</Button>
    </div>
  )
  const search = (
    <label className="relative min-w-[220px] flex-1 max-md:basis-full">
      <span className="sr-only">Pesquisar ativos</span>
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
      <input type="search" value={value.q} onChange={(e) => onChange({ q: e.target.value })}
        placeholder="Pesquisar por nome, tipo ou serviço" className={cn(controlClass(false, 'sm'), '!pl-9 font-normal')} />
    </label>
  )
  if (inPane) {
    // The assistant's pane: search always visible, the three dropdowns behind one disclosure.
    return (
      <div className="flex flex-col gap-2" role="search" aria-label="Filtrar ativos">
        {search}
        <details className="group" open={selecting}>
          <summary className="cursor-pointer text-[0.8125rem] font-semibold text-brand marker:content-none [&::-webkit-details-marker]:hidden">
            Filtros{selecting ? ' (ativos)' : ''}
          </summary>
          <div className="mt-2 flex flex-wrap gap-2">{selects}</div>
        </details>
        {clear}
      </div>
    )
  }
  return (
    <div className="flex flex-wrap items-center gap-2.5" role="search" aria-label="Filtrar ativos">
      {search}
      {collapsible && !selecting && (
        <Button variant="secondary" size="sm" icon={<ListFilter className="size-4" aria-hidden />} aria-expanded={showSelects}
          aria-controls="asset-filter-selects" onClick={() => setExpanded(!expanded)}>Filtros</Button>
      )}
      {showSelects && (
        <div id="asset-filter-selects" className="contents">{selects}</div>
      )}
      {clear}
    </div>
  )
}
