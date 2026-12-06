import { Segmented } from '@alinha/ui'
import { useRoadmaps } from './queries'

interface Props {
  /** The framework of the roadmap shown now. */
  current: string | undefined
  onChange: (framework: string) => void
}

/** "NIS2 — Regime Jurídico da Cibersegurança" → "NIS2": the catalogue title's short name, for a segment. */
export const shortTitle = (title: string) => title.split(' — ')[0].trim() || title

/**
 * Which framework's roadmap the register links to, when more than one framework has a roadmap (one roadmap per
 * framework: a SOC-CMM assessment never replaces the NIS2/QNRCS roadmap). Nothing with one roadmap or none.
 */
export function RoadmapFrameworkPicker({ current, onChange }: Props) {
  const roadmaps = useRoadmaps()
  const list = roadmaps.data ?? []
  if (list.length < 2) return null
  return (
    <div className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-2">
      <div className="flex flex-col">
        <span id="roadmap-framework" className="text-[0.875rem] font-semibold text-ink">Roadmap</span>
        <span className="text-[0.8125rem] text-muted">As ações que ligar ou propuser vão para o roadmap escolhido.</span>
      </div>
      <Segmented labelledBy="roadmap-framework" value={current ?? null} onChange={onChange}
        options={list.map((r) => ({ value: r.framework, label: shortTitle(r.frameworkTitle) }))} />
    </div>
  )
}
