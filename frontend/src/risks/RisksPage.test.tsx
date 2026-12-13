import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ApiError } from '@alinha/plugin-sdk'
import { RisksPage } from './RisksPage'
import { ANA, ASSETS, MATRIX, MATRIX_5X5, OWNERS, RISKS, ROADMAP, USER_NAMES, page, risk } from '../test/fixtures'
import { CONSULTANT, RESPONSIBLE, fakeApi, renderWithHost, SAVE_WAIT_MS } from '../test/renderWithHost'

/** A Designated Officer once the roadmap is validated (assessment#8): reads it too. */
const VALIDATED = (resource: string, action = 'read') => (resource === 'roadmap' && action === 'read') || RESPONSIBLE(resource, action)

const LIST = '/risk-assets/risks?page=0&pageSize=100'
const ASSET_LIST = '/risk-assets/assets?page=0&pageSize=100'

const routes = (over: Record<string, unknown> = {}) => ({
  [LIST]: page(RISKS),
  '/risk-assets/risk-matrix': MATRIX,
  [ASSET_LIST]: page(ASSETS),
  '/risk-assets/risk-owners': OWNERS,
  'POST /users/names': USER_NAMES,
  ...over,
})

/** Rows of the register (not of the heat map), without the header row. */
const rows = () => within(screen.getByRole('table', { name: /Riscos registados/ })).getAllByRole('row').slice(1)

describe('RisksPage', () => {
  it('shows the total of the own exposure estimates above the register, formatted pt-PT', async () => {
    const withExposure = [{ ...RISKS[0], exposureMinEur: 1000, exposureMaxEur: 25000 }, RISKS[1], RISKS[2]]
    renderWithHost(<RisksPage />, {
      host: {
        api: fakeApi(routes({
          [LIST]: page(withExposure),
          '/risk-assets/risks/exposure-summary': { minTotalEur: 11000, maxTotalEur: 125000, withEstimate: 2, openRisks: 3, mitigationTotalEur: 7500, withMitigationCost: 2 },
        })),
      },
    })

    const line = await screen.findByTestId('exposure-summary')
    const text = (line.textContent ?? '').replace(/[\u00a0\u202f]/g, ' ')
    expect(text).toContain('Exposição estimada total: entre 11 000 € e 125 000 €, em 2 de 3 riscos com estimativa')
    expect(text).toContain('Não é calculada pelo sistema')
    const [first, second] = rows()
    expect((first.textContent ?? '').replace(/[\u00a0\u202f]/g, ' ')).toContain('Exposição estimada: entre 1000 € e 25 000 €')
    expect(second).not.toHaveTextContent('Exposição estimada')
    expect(await screen.findByTestId('mitigation-summary')).toHaveTextContent(/Custo previsto dos tratamentos:\s*7\s?500\s?€, em 2 riscos/)
  })

  it('shows what a risk\'s treatment is expected to cost and by when, in the list and in its detail', async () => {
    const planned = { ...RISKS[0], treatment: 'mitigate' as const, mitigationCostEur: 4500, mitigationDueOn: '2027-03-31' }
    renderWithHost(<RisksPage />, {
      url: '/org/acme/risks?risk=r1', host: { can: RESPONSIBLE, api: fakeApi(routes({ [LIST]: page([planned, ...RISKS.slice(1)]) })) },
    })

    const detail = await screen.findByRole('dialog')
    expect((detail.textContent ?? '').replace(/[\u00a0\u202f]/g, ' ')).toContain('4500 € até 31/03/2027')
    expect(within(detail).getByText('Custo e prazo do tratamento')).toBeTruthy()
  })

  it('says there are no estimates yet instead of a total of zero', async () => {
    renderWithHost(<RisksPage />, {
      host: {
        api: fakeApi(routes({ '/risk-assets/risks/exposure-summary': { minTotalEur: 0, maxTotalEur: 0, withEstimate: 0, openRisks: 3, mitigationTotalEur: 0, withMitigationCost: 0 } })),
      },
    })
    expect(await screen.findByTestId('exposure-summary')).toHaveTextContent('ainda sem estimativas, em 0 de 3 riscos')
  })

  it('shows the Designated Officer the estimate in the risk\'s detail, as the company\'s own', async () => {
    const saved = { ...RISKS[0], exposureMinEur: 1000, exposureMaxEur: 25000 }
    renderWithHost(<RisksPage />, {
      url: '/org/acme/risks?risk=r1', host: { can: RESPONSIBLE, api: fakeApi(routes({ [LIST]: page([saved, ...RISKS.slice(1)]) })) },
    })
    const dialog = await screen.findByRole('dialog')
    const text = (within(dialog).getByText('Exposição estimada').nextElementSibling?.textContent ?? '').replace(/[\u00a0\u202f]/g, ' ')
    expect(text).toContain('entre 1000 € e 25 000 € (estimativa da própria empresa)')
  })

  it('shows no total when the summary cannot be read, and the register still works', async () => {
    renderWithHost(<RisksPage />, { host: { api: fakeApi(routes()) } })
    await screen.findByRole('heading', { name: /Riscos registados · 3/ })
    expect(screen.queryByTestId('exposure-summary')).not.toBeInTheDocument()
  })

  it('lists the risks in the API order, with the level the server sent', async () => {
    // The server's level wins even where the bands would say otherwise: the UI never computes it.
    const odd = [RISKS[0], { ...RISKS[1], level: 'high' as const }, RISKS[2]]
    renderWithHost(<RisksPage />, { host: { api: fakeApi(routes({ [LIST]: page(odd) })) } })

    await screen.findByRole('heading', { name: /Riscos registados · 3/ })
    const [first, second, third] = rows()
    expect(first).toHaveTextContent('Ransomware no servidor de produção')
    expect(second).toHaveTextContent('Acesso ao ERP sem MFA')
    expect(third).toHaveTextContent('Phishing aos colaboradores')
    expect(within(second).getByText('Alto')).toBeInTheDocument()
  })

  it('shows asset names, the whole organization, treatment and owner', async () => {
    renderWithHost(<RisksPage />, { host: { api: fakeApi(routes()) } })
    const table = await screen.findByRole('table', { name: /Riscos registados/ })
    const [first, , third] = within(table).getAllByRole('row').slice(1)
    expect(within(first).getByText('Servidor de produção')).toBeInTheDocument()
    expect(within(first).getByText('Mitigar')).toBeInTheDocument()
    expect(await within(first).findByText('Rui Santos')).toBeInTheDocument()
    expect(within(third).getByText('Toda a organização')).toBeInTheDocument()
    expect(within(third).getByText('Aceitar')).toBeInTheDocument()
    expect(within(first).getByText('Ransomware no servidor de produção')).toBeInTheDocument()
  })

  it('says when a risk\'s asset is no longer in the inventory', async () => {
    renderWithHost(<RisksPage />, { host: { api: fakeApi(routes({ [LIST]: page([risk({ id: 'x', assetId: 'gone', threat: 'Órfão' })]) })) } })
    expect(await screen.findAllByText('Ativo removido do inventário')).not.toHaveLength(0)
  })

  it('highlights the most severe risk and opens it', async () => {
    renderWithHost(<RisksPage />, { host: { api: fakeApi(routes()) } })
    const card = (await screen.findByRole('heading', { name: 'Risco mais grave' })).parentElement!
    expect(within(card).getByText('Ransomware no servidor de produção')).toBeInTheDocument()
    expect(within(card).getByText('Alto')).toBeInTheDocument()

    fireEvent.click(within(card.parentElement!).getByRole('button', { name: 'Abrir risco' }))
    expect(await screen.findByRole('dialog', { name: 'Ransomware no servidor de produção' })).toBeInTheDocument()
  })

  it('mentions other risks with the same top score', async () => {
    const tied = [RISKS[0], { ...RISKS[1], id: 'r9', score: 6, level: 'high' as const }, RISKS[2]]
    renderWithHost(<RisksPage />, { host: { api: fakeApi(routes({ [LIST]: page(tied) })) } })
    expect(await screen.findByText('Há mais 1 risco com a mesma gravidade.')).toBeInTheDocument()
  })

  it('reads every page of the register', async () => {
    const many = Array.from({ length: 101 }, (_, i) => risk({ id: `p${i}`, threat: `Risco ${i}` }))
    renderWithHost(<RisksPage />, {
      host: {
        api: fakeApi(routes({
          [LIST]: page(many.slice(0, 100), 101),
          '/risk-assets/risks?page=1&pageSize=100': page(many.slice(100), 101, 1),
        })),
      },
    })
    expect(await screen.findByRole('heading', { name: /Riscos registados · 101/ })).toBeInTheDocument()
  })

  it('filters the list by a cell of the heat map, and shows them all again', async () => {
    renderWithHost(<RisksPage />, { host: { api: fakeApi(routes()) } })
    await screen.findByRole('table', { name: /Riscos registados/ })
    fireEvent.click(screen.getByRole('button', { name: 'Probabilidade Média, impacto Alto: nível Alto, 1 risco' }))

    expect(rows()).toHaveLength(1)
    expect(screen.getByText('A mostrar 1 de 3 riscos (filtro).')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar todos' }))
    expect(rows()).toHaveLength(3)
  })

  it('says when a cell of the heat map has no risk', async () => {
    renderWithHost(<RisksPage />, { url: '/portfolio/acme/risks?likelihood=3&impact=3', host: { api: fakeApi(routes()) } })
    expect(await screen.findByText('Nenhum risco neste quadrado da matriz.')).toBeInTheDocument()
  })

  it('draws a 5×5 matrix from the server without code changes', async () => {
    renderWithHost(<RisksPage />, { host: { api: fakeApi(routes({ '/risk-assets/risk-matrix': MATRIX_5X5 })) } })
    const map = await screen.findByRole('table', { name: /Matriz de risco/ })
    expect(within(map).getAllByRole('button')).toHaveLength(25)
    expect(screen.getByText('5×5')).toBeInTheDocument()
  })

  it('counts the risks of each level as the server classified them', async () => {
    renderWithHost(<RisksPage />, { host: { api: fakeApi(routes()) } })
    const counts = await screen.findByRole('list', { name: 'Riscos por nível' })
    expect(within(counts).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Alto1', 'Médio1', 'Baixo1'])
  })

  it('asks the consultant to decide the treatment of high risks', async () => {
    const undecided = [{ ...RISKS[0], treatment: null }, ...RISKS.slice(1)]
    renderWithHost(<RisksPage />, { host: { api: fakeApi(routes({ [LIST]: page(undecided) })) } })
    const next = await screen.findByRole('region', { name: 'Próxima ação' })
    expect(within(next).getByRole('heading', { name: 'Decida o tratamento de 1 risco alto' })).toBeInTheDocument()
    fireEvent.click(within(next).getByRole('button', { name: /Abrir risco/ }))
    expect(await screen.findByRole('dialog', { name: 'Ransomware no servidor de produção' })).toBeInTheDocument()
  })

  it('asks to link roadmap actions to a high risk being mitigated without any', async () => {
    const unlinked = [{ ...RISKS[0], actionIds: [] }, ...RISKS.slice(1)]
    renderWithHost(<RisksPage />, { host: { api: fakeApi(routes({ [LIST]: page(unlinked) })) } })
    const next = await screen.findByRole('region', { name: 'Próxima ação' })
    expect(within(next).getByRole('heading', { name: 'Ligue ações do roadmap a 1 risco alto' })).toBeInTheDocument()
    expect(within(next).getByText(/Ao mitigar, ligue ações do roadmap: sobem de prioridade\./)).toBeInTheDocument()
  })

  it('counts the roadmap actions linked to each risk', async () => {
    renderWithHost(<RisksPage />, { host: { api: fakeApi(routes()) } })
    const table = await screen.findByRole('table', { name: /Riscos registados/ })
    expect(within(table).getByRole('columnheader', { name: 'Ações ligadas' })).toBeInTheDocument()
    const [first, second] = within(table).getAllByRole('row').slice(1)
    expect(within(first).getByText('2 ações')).toBeInTheDocument()
    expect(within(second).getByText('Nenhuma')).toBeInTheDocument()
    // Sorting by it brings the risks without actions first, on request.
    fireEvent.click(within(within(table).getByRole('columnheader', { name: 'Ações ligadas' })).getByRole('button'))
    fireEvent.click(within(within(table).getByRole('columnheader', { name: 'Ações ligadas' })).getByRole('button'))
    expect(within(table).getAllByRole('row').slice(1).at(-1)).toHaveTextContent('Ransomware no servidor de produção')
  })

  it('tells the consultant when the roadmap could not be ordered by the risks', async () => {
    const unranked = { ...ROADMAP, rankingVersion: 'planned-order/1', rankingApplied: false }
    renderWithHost(<RisksPage />, { url: '/portfolio/acme/risks', host: { api: fakeApi(routes({ '/assessment/roadmap': unranked })) } })
    expect(await screen.findByText(/não foi possível ordenar o roadmap pelos riscos/)).toBeInTheDocument()
  })

  it('offers one roadmap per framework when several have one, and reads the chosen one', async () => {
    const roadmaps = [
      { framework: 'nis2-qnrcs', frameworkTitle: 'NIS2 — Regime Jurídico da Cibersegurança', roadmapId: 'rm1', assessmentId: 'a1', validated: false, generatedAt: '2026-12-01T10:00:00Z' },
      { framework: 'soc-cmm', frameworkTitle: 'SOC-CMM — Maturidade das operações de segurança', roadmapId: 'rm2', assessmentId: 'a2', validated: false, generatedAt: '2026-12-02T10:00:00Z' },
    ]
    const api = fakeApi(routes({
      '/assessment/roadmaps': roadmaps,
      '/assessment/roadmap': { ...ROADMAP, framework: 'nis2-qnrcs' },
      '/assessment/roadmap?framework=soc-cmm': { ...ROADMAP, id: 'rm2', framework: 'soc-cmm', actions: [] },
    }))
    const { router } = renderWithHost(<RisksPage />, { host: { api } })

    const nis2 = await screen.findByRole('radio', { name: 'NIS2' })
    expect(nis2).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(screen.getByRole('radio', { name: 'SOC-CMM' }))

    await waitFor(() => expect(router.state.location.search).toContain('roadmap=soc-cmm'))
    await waitFor(() => expect(api).toHaveBeenCalledWith('/assessment/roadmap?framework=soc-cmm', expect.anything()))
  })

  it('shows no roadmap choice with a single framework', async () => {
    renderWithHost(<RisksPage />, { host: { api: fakeApi(routes({ '/assessment/roadmaps': [], '/assessment/roadmap': ROADMAP })) } })
    await screen.findByRole('heading', { name: /Riscos registados/ })
    expect(screen.queryByText('As ações que ligar ou propuser vão para o roadmap escolhido.')).not.toBeInTheDocument()
  })

  it('says nothing about the ordering when the roadmap is ranked', async () => {
    renderWithHost(<RisksPage />, { url: '/portfolio/acme/risks', host: { api: fakeApi(routes({ '/assessment/roadmap': { ...ROADMAP, rankingApplied: true } })) } })
    await screen.findByRole('table', { name: /Riscos registados/ })
    expect(screen.queryByText(/não foi possível ordenar o roadmap/)).not.toBeInTheDocument()
  })

  it('says nothing about the roadmap when a save moved no action', async () => {
    const api = fakeApi(routes({ '/assessment/roadmap': ROADMAP, 'PUT /risk-assets/risks/r1': { ...RISKS[0], version: 4 } }))
    renderWithHost(<RisksPage />, { url: '/portfolio/acme/risks?risk=r1', host: { api } })
    const dialog = await screen.findByRole('dialog', { name: 'Ransomware no servidor de produção' })
    fireEvent.change(within(dialog).getByRole('textbox', { name: /^Fragilidade/ }), { target: { value: 'Sem cópias fora do servidor' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar alterações' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Ransomware no servidor de produção' })).not.toBeInTheDocument(),
      { timeout: SAVE_WAIT_MS })
    await waitFor(() => expect(api).toHaveBeenCalledTimes(api.mock.calls.length))
    expect(screen.queryByText(/subiram no roadmap/)).not.toBeInTheDocument()
  })

  it('says the linked actions moved up the roadmap after saving a high risk, with before and after', async () => {
    // Before the save the backups action is 3rd; the save raises it to 2nd.
    const lower = { ...ROADMAP, actions: ROADMAP.actions.map((a) => (a.rank === 2 ? { ...a, rank: 3 } : a.rank === 3 ? { ...a, rank: 2 } : a)) }
    let savedOnce = false
    const api = fakeApi(routes({
      '/assessment/roadmap': () => (savedOnce ? ROADMAP : lower),
      'PUT /risk-assets/risks/r1': () => { savedOnce = true; return { ...RISKS[0], version: 4 } },
    }))
    renderWithHost(<RisksPage />, { url: '/portfolio/acme/risks?risk=r1', host: { api } })
    const dialog = await screen.findByRole('dialog', { name: 'Ransomware no servidor de produção' })
    fireEvent.change(within(dialog).getByRole('textbox', { name: /^Fragilidade/ }), { target: { value: 'Sem cópias fora do servidor' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar alterações' }))
    // The page is inert while the drawer closes (slower on CI): wait for it to go before using the notice.
    // The drawer closes only once the save answers, which can take over a second on a busy runner.
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Ransomware no servidor de produção' })).not.toBeInTheDocument(),
      { timeout: SAVE_WAIT_MS })
    const status = await screen.findByText('As ações ligadas ao risco "Ransomware no servidor de produção" subiram no roadmap.',
      {}, { timeout: SAVE_WAIT_MS })
    fireEvent.click(await within(status.closest('[role="status"]') as HTMLElement).findByRole('button', { name: 'Ver antes e depois' }))
    const before = await screen.findByRole('dialog', { name: 'Antes e depois no roadmap' })
    expect(within(before).getByLabelText('Subiu 1 posições: era a 3.ª, agora é a 2.ª')).toBeInTheDocument()
    expect(within(before).getAllByRole('listitem')).toHaveLength(1)
  })

  it('shows no next action when every high risk has a treatment', async () => {
    renderWithHost(<RisksPage />, { host: { api: fakeApi(routes()) } })
    await screen.findByRole('table', { name: /Riscos registados/ })
    expect(screen.queryByRole('region', { name: 'Próxima ação' })).not.toBeInTheDocument()
  })

  it('exports the register', async () => {
    const urls: Blob[] = []
    URL.createObjectURL = (b: Blob) => { urls.push(b); return 'blob:x' }
    URL.revokeObjectURL = () => {}
    HTMLAnchorElement.prototype.click = () => {}
    renderWithHost(<RisksPage />, { host: { api: fakeApi(routes()) } })
    fireEvent.click(await screen.findByRole('button', { name: 'Exportar registo' }))
    expect(await urls[0].text()).toContain('Ransomware no servidor de produção')
  })

  it('tells the Designated Officer the register opens once the roadmap is validated (alinha#240)', async () => {
    const notReleased = new ApiError(409, LIST, undefined, { code: 'ROADMAP_NOT_VALIDATED', detail: 'x' })
    renderWithHost(<RisksPage />, { url: '/org/acme/risks', host: { can: RESPONSIBLE, api: fakeApi(routes({ [LIST]: notReleased })) } })

    expect(await screen.findByText('Os riscos ainda estão em preparação')).toBeInTheDocument()
    expect(screen.getByText('O registo de riscos fica disponível depois de o consultor validar o roadmap.')).toBeInTheDocument()
  })

  it('lets the Designated Officer read the register, without editing', async () => {
    renderWithHost(<RisksPage />, { url: '/org/acme/risks?risk=r1', host: { can: RESPONSIBLE, api: fakeApi(routes()) } })

    expect(await screen.findByRole('heading', { name: 'Riscos', level: 1 })).toBeInTheDocument()
    expect(await screen.findByText(/Só de leitura/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Novo risco' })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Próxima ação' })).not.toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'O que está a ser feito', hidden: true })).toBeInTheDocument()
    // The Designated Officer reads the plain-language sentence; the technical name stays in the drawer.
    const table = screen.getByRole('table', { name: /Riscos registados/, hidden: true })
    expect(within(table).getByText('Um vírus pode parar a produção durante dias.')).toBeInTheDocument()
    const drawer = await screen.findByRole('dialog', { name: 'Um vírus pode parar a produção durante dias.' })
    expect(within(drawer).getByText('Ransomware no servidor de produção')).toBeInTheDocument()
    expect(within(drawer).getByText('Média × Alto = 6 (probabilidade × impacto)')).toBeInTheDocument()
    expect(await within(drawer).findByText('Rui Santos')).toBeInTheDocument()
    expect(within(drawer).queryByRole('textbox')).not.toBeInTheDocument()
    expect(within(drawer).queryByRole('button', { name: 'Guardar alterações' })).not.toBeInTheDocument()
  })

  it('tells the Designated Officer why an accepted risk was accepted', async () => {
    renderWithHost(<RisksPage />, { url: '/org/acme/risks?risk=r3', host: { can: RESPONSIBLE, api: fakeApi(routes()) } })
    const drawer = await screen.findByRole('dialog', { name: 'Phishing aos colaboradores' })
    expect(within(drawer).getByText('Porque foi aceite')).toBeInTheDocument()
    expect(within(drawer).getByText('Formação anual já cobre o essencial.')).toBeInTheDocument()
    expect(within(drawer).queryByText('Nome técnico')).not.toBeInTheDocument()
  })

  it('shows the Designated Officer the roadmap actions that reduce a risk, once the roadmap can be read', async () => {
    renderWithHost(<RisksPage />, { url: '/org/acme/risks?risk=r1', host: { can: VALIDATED, api: fakeApi(routes({ '/assessment/roadmap': ROADMAP })) } })
    const drawer = await screen.findByRole('dialog', { name: 'Um vírus pode parar a produção durante dias.' })
    const section = await within(drawer).findByRole('region', { name: 'Ações do roadmap que reduzem este risco' })
    expect(within(section).getByText('Ativar dois fatores no acesso remoto')).toBeInTheDocument()
    expect(within(section).getByText('1.ª no roadmap')).toBeInTheDocument()
    expect(within(section).getByText('Regulamento 756/2026, anexos I e III, PR.GA-3')).toBeInTheDocument()
    const table = screen.getByRole('table', { name: /Riscos registados/, hidden: true })
    expect(within(table).getByText(/2 ações no roadmap/)).toBeInTheDocument()
  })

  it('hides the roadmap actions from the Designated Officer until the roadmap is validated', async () => {
    const api = fakeApi(routes())
    renderWithHost(<RisksPage />, { url: '/org/acme/risks?risk=r1', host: { can: RESPONSIBLE, api } })
    const drawer = await screen.findByRole('dialog', { name: 'Um vírus pode parar a produção durante dias.' })
    expect(within(drawer).queryByText('Ações do roadmap que reduzem este risco')).not.toBeInTheDocument()
    expect(api.mock.calls.some(([path]) => path === '/assessment/roadmap')).toBe(false)
  })

  it('does not open the wizard for the Designated Officer', async () => {
    renderWithHost(<RisksPage />, { url: '/org/acme/risks?new=1', host: { can: RESPONSIBLE, api: fakeApi(routes()) } })
    await screen.findByRole('table', { name: /Riscos registados/ })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('invites the consultant to register the first risk', async () => {
    renderWithHost(<RisksPage />, { host: { api: fakeApi(routes({ [LIST]: page([]) })) } })
    expect(await screen.findByText('Ainda não há riscos registados')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Registar o primeiro risco' }))
    expect(await screen.findByRole('dialog', { name: 'Novo risco' })).toBeInTheDocument()
  })

  it('tells the Designated Officer when no risk is registered yet', async () => {
    renderWithHost(<RisksPage />, { url: '/org/acme/risks', host: { can: RESPONSIBLE, api: fakeApi(routes({ [LIST]: page([]) })) } })
    expect(await screen.findByText('A sua consultora ainda não registou riscos da organização.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Registar o primeiro risco' })).not.toBeInTheDocument()
  })

  it('shows an error with a retry when the register cannot be read', async () => {
    const api = fakeApi(routes({ [LIST]: new ApiError(503, LIST, undefined, { code: 'X', detail: 'Serviço indisponível.' }) }))
    renderWithHost(<RisksPage />, { host: { api } })
    fireEvent.click(await screen.findByRole('button', { name: 'Tentar de novo' }))
    await waitFor(() => expect(api.mock.calls.filter(([p]) => p === LIST).length).toBeGreaterThan(1))
  })

  it('still shows the register when the owners cannot be read', async () => {
    renderWithHost(<RisksPage />, {
      host: { api: fakeApi(routes({ '/risk-assets/risk-owners': new ApiError(503, 'x', undefined, { code: 'IDENTITY_UNAVAILABLE', detail: 'x' }) })) },
    })
    const table = await screen.findByRole('table', { name: /Riscos registados/ })
    expect(within(table).getAllByRole('row')).toHaveLength(4)
  })

  it('names a former owner from the directory, not from the current members (risk-assets#26)', async () => {
    const former = risk({ id: 'r9', threat: 'Fuga de dados de clientes', ownerId: ANA })
    renderWithHost(<RisksPage />, { host: { api: fakeApi(routes({ [LIST]: page([former]) })) } })

    const table = await screen.findByRole('table', { name: /Riscos registados/ })
    expect(await within(table).findByText('Utilizador removido')).toBeInTheDocument()
  })

  it('asks the directory for the owners of the register, once', async () => {
    const api = fakeApi(routes())
    renderWithHost(<RisksPage />, { host: { api } })

    await screen.findByRole('table', { name: /Riscos registados/ })
    await waitFor(() => expect(api.mock.calls.filter(([p]) => p === '/users/names')).toHaveLength(1))
    const [, init] = api.mock.calls.find(([p]) => p === '/users/names')!
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({ subjects: [OWNERS[0].id] })
  })

  it('still shows the register, never an id, when the names cannot be read', async () => {
    renderWithHost(<RisksPage />, {
      host: { api: fakeApi(routes({ 'POST /users/names': new ApiError(503, 'x', undefined, { code: 'IDENTITY_UNAVAILABLE', detail: 'x' }) })) },
    })

    const table = await screen.findByRole('table', { name: /Riscos registados/ })
    await waitFor(() => expect(rows()[0]).toHaveTextContent('Utilizador'))
    expect(table).not.toHaveTextContent(OWNERS[0].id)
  })

  it('shows the status, an overdue review, and filters by status', async () => {
    renderWithHost(<RisksPage />, { host: { api: fakeApi(routes()) } })
    await screen.findByRole('heading', { name: /Riscos registados · 3/ })
    const [first, , third] = rows()
    expect(within(first).getByText('Em tratamento')).toBeInTheDocument()
    expect(within(first).getByText('Rever a 16/04/2027')).toBeInTheDocument()
    expect(within(third).getByText('Revisão atrasada')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('radio', { name: 'Aceite' }))
    expect(rows()).toHaveLength(1)
    expect(rows()[0]).toHaveTextContent('Phishing aos colaboradores')
  })

  it('reads the archived risks only when asked, and leaves them out of the heat map', async () => {
    const archived = risk({ id: 'r9', threat: 'Servidor abatido', status: 'archived', archivedReason: 'Desativado em novembro' })
    const api = fakeApi(routes({ '/risk-assets/risks?includeArchived=true&page=0&pageSize=100': page([...RISKS, archived]) }))
    renderWithHost(<RisksPage />, { host: { api } })
    await screen.findByRole('heading', { name: /Riscos registados · 3/ })

    fireEvent.click(screen.getByRole('checkbox', { name: 'Mostrar riscos arquivados' }))
    expect(await screen.findByRole('heading', { name: /Riscos registados · 4/ })).toBeInTheDocument()
    expect(rows().some((r) => r.textContent?.includes('Servidor abatido'))).toBe(true)
    fireEvent.click(screen.getByRole('radio', { name: 'Arquivado' }))
    expect(rows()).toHaveLength(1)
  })

  it('places the risks after the actions on the heat map', async () => {
    renderWithHost(<RisksPage />, { host: { api: fakeApi(routes()) } })
    await screen.findByRole('heading', { name: /Riscos registados · 3/ })
    const levels = screen.getByRole('list', { name: 'Riscos por nível' })
    expect(within(levels).getAllByRole('listitem')[0]).toHaveTextContent('1')
    fireEvent.click(screen.getByRole('radio', { name: 'Depois das ações' }))
    // r1 (high) is expected to be low after its actions: no high risk is left.
    expect(within(levels).getAllByRole('listitem')[0]).toHaveTextContent('0')
    expect(screen.getByText(/Mostra o risco residual previsto/)).toBeInTheDocument()
  })
})

describe('RisksPage AI questions', () => {
  const reply = { id: 'c1', messages: [{ role: 'assistant', text: 'Comece pelo risco de ransomware.', sources: [], organizationSources: [], notAnswered: false, heldForReview: false, createdAt: '2026-12-14T10:00:00Z' }] }
  const withAssistant = () => routes({ 'POST /assistant/conversations': { id: 'c1', messages: [] }, '/assistant/conversations/c1/messages': reply })

  it('sends the question clicked to the assistant', async () => {
    const api = fakeApi(withAssistant())
    renderWithHost(<RisksPage />, { host: { api, can: RESPONSIBLE } })

    fireEvent.click(await screen.findByRole('button', { name: 'Que risco tratar primeiro?' }))

    expect(await screen.findByText('Comece pelo risco de ransomware.')).toBeInTheDocument()
    const [, init] = api.mock.calls.find(([path]) => path === '/assistant/conversations/c1/messages')!
    expect(JSON.parse((init as RequestInit).body as string).text).toMatch(/qual devo tratar primeiro/)
  })

  it('does not offer it to someone who may not use the assistant', async () => {
    renderWithHost(<RisksPage />, { host: { api: fakeApi(withAssistant()), can: CONSULTANT } })

    await screen.findByRole('table', { name: /Riscos registados/ })
    expect(screen.queryByRole('button', { name: 'Que risco tratar primeiro?' })).not.toBeInTheDocument()
  })
})
