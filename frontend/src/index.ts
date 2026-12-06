import { definePlugin } from '@alinha/plugin-sdk'
import { Boxes, Grid3x3 } from 'lucide-react'
import { ClientAssetsPage, ConsultantAssetsPage } from './assets/AssetsPage'
import { RisksPage } from './risks/RisksPage'
import { useRiskAssetsSearch } from './search'

/**
 * The plugin's frontend entry point. The shell reads this object and mounts
 * the routes and the menu — nothing to register by hand in the shell.
 *   area 'client'     → /org/:org/<path>
 *   area 'consultant' → /portfolio/:org/<path>
 * User-visible text (title, label) is in European Portuguese, plain language
 * (UI requirement in the technical report). Paths are in English.
 *
 * The risk register needs `risk:read`: the consultant edits it, the Designated Officer reads it, and an analyst
 * sees neither the menu entry nor the page (least privilege, docs/rbac.md). The inventory needs `asset:read`: the
 * Designated Officer and analysts fill it in, the consultant reads it to register risks.
 */
const risks = { path: 'risks', handle: { title: 'Riscos', resource: 'risk' }, Component: RisksPage }

export default definePlugin({
  id: 'risk-assets',
  name: 'Risk & Assets',
  routes: {
    client: [
      { path: 'assets', handle: { title: 'Ativos', resource: 'asset' }, Component: ClientAssetsPage },
      risks,
    ],
    consultant: [
      { path: 'assets', handle: { title: 'Ativos', resource: 'asset' }, Component: ConsultantAssetsPage },
      risks,
    ],
  },
  useSearchEntries: useRiskAssetsSearch,
  nav: [
    { label: 'Ativos', path: 'assets', area: 'client', icon: Boxes, resource: 'asset', order: 50, mobileOrder: 30 },
    { label: 'Ativos', path: 'assets', area: 'consultant', icon: Boxes, resource: 'asset', order: 50 },
    { label: 'Riscos', path: 'risks', area: 'client', icon: Grid3x3, resource: 'risk', order: 55, mobileOrder: 40 },
    { label: 'Riscos', path: 'risks', area: 'consultant', icon: Grid3x3, resource: 'risk', order: 55 },
  ],
})
