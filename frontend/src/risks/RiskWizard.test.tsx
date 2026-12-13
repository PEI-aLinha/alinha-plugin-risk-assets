import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ApiError } from '@alinha/plugin-sdk'
import { RisksPage } from './RisksPage'
import { ACT_MFA, ASSETS, ERP, MATRIX, OWNERS, RISKS, ROADMAP, RUI, SERVER, USER_NAMES, page } from '../test/fixtures'
import { fakeApi, renderWithHost, SAVE_WAIT_MS } from '../test/renderWithHost'

const routes = (post: unknown = (_: string, init?: RequestInit) => ({ ...RISKS[0], ...JSON.parse(String(init?.body)), id: 'new' })) => ({
  '/risk-assets/risks?page=0&pageSize=100': page(RISKS),
  '/risk-assets/risk-matrix': MATRIX,
  '/risk-assets/assets?page=0&pageSize=100': page(ASSETS),
  '/risk-assets/risk-owners': OWNERS,
  '/assessment/roadmap': ROADMAP,
  'POST /users/names': USER_NAMES,
  'POST /risk-assets/risks': post,
})

const open = async (url = '/portfolio/acme/risks?new=1', api = fakeApi(routes())) => {
  const view = renderWithHost(<RisksPage />, { url, host: { api } })
  const dialog = await screen.findByRole('dialog', { name: 'Novo risco' })
  return { ...view, api, dialog }
}

/** Two waits of SAVE_WAIT_MS each: more than Vitest's default 5 s per test. */
const SAVE_TEST_TIMEOUT_MS = 15_000

const next = (dialog: HTMLElement) => fireEvent.click(within(dialog).getByRole('button', { name: 'Seguinte' }))
const threat = (dialog: HTMLElement) => within(dialog).getByRole('textbox', { name: 'Ameaça' })

/** Fills step 1 and 2 and lands on step 3. */
async function toLastStep(dialog: HTMLElement) {
  fireEvent.change(threat(dialog), { target: { value: '  Ransomware no servidor  ' } })
  next(dialog)
  fireEvent.click(await within(dialog).findByRole('radio', { name: /Média/ }))
  fireEvent.click(within(dialog).getByRole('radio', { name: /^Alto/ }))
  next(dialog)
  await within(dialog).findByText(/Passo 3 de 3/)
}

const sentBody = (api: ReturnType<typeof fakeApi>) => {
  const call = api.mock.calls.find(([path, init]) => path === '/risk-assets/risks' && (init as RequestInit | undefined)?.method === 'POST')
  return JSON.parse(String((call![1] as RequestInit).body))
}

describe('RiskWizard', () => {
  it('asks each step\'s fields before going on', async () => {
    const { dialog } = await open()
    next(dialog)
    expect(await within(dialog).findByText('Descreva o que pode acontecer.')).toBeInTheDocument()
    expect(threat(dialog)).toHaveFocus()

    fireEvent.change(threat(dialog), { target: { value: 'Ransomware' } })
    expect(within(dialog).queryByText('Descreva o que pode acontecer.')).not.toBeInTheDocument()
    next(dialog)
    await within(dialog).findByText(/Passo 2 de 3/)
    next(dialog)
    expect(await within(dialog).findByText('Escolha a probabilidade.')).toBeInTheDocument()
    expect(within(dialog).getByText('Escolha o impacto.')).toBeInTheDocument()
  })

  it('explains a term next to its field', async () => {
    const { dialog } = await open()
    const [assetHelp, threatHelp] = within(dialog).getAllByRole('button', { name: 'O que é?' })
    expect(assetHelp).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(threatHelp)
    expect(threatHelp).toHaveAttribute('aria-expanded', 'true')
    expect(within(dialog).getByText(/O acontecimento que causa o problema/)).toBeInTheDocument()
    // The help is not part of the field's name.
    expect(threat(dialog)).toBeInTheDocument()
  })

  it('offers only this organization\'s assets, or none', async () => {
    const { dialog } = await open()
    fireEvent.click(within(dialog).getByRole('combobox', { name: /Ativo afetado/ }))
    const options = (await screen.findAllByRole('option')).map((o) => o.textContent)
    expect(options).toEqual([
      expect.stringContaining('Sem ativo concreto'),
      expect.stringContaining('Servidor de produção'),
      expect.stringContaining('ERP'),
    ])
  })

  it('previews the level with the server\'s bands and registers the risk', async () => {
    const { dialog, api } = await open(`/portfolio/acme/risks?new=1&asset=${SERVER}`)
    await toLastStep(dialog)
    expect(within(dialog).getByText('Ransomware no servidor')).toBeInTheDocument() // the summary of step 1

    fireEvent.click(within(dialog).getByRole('radio', { name: /Mitigar/ }))
    fireEvent.click(await within(dialog).findByRole('checkbox', { name: /Ativar dois fatores/ }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Registar risco' }))

    // The toast is shown just before the drawer closes: waiting for it gives the close the CI's time, not the default 1 s.
    expect(await screen.findByText('Risco "Ransomware no servidor" registado', {}, { timeout: SAVE_WAIT_MS })).toBeInTheDocument()
    await waitFor(
      () => expect(screen.queryByRole('dialog', { name: 'Novo risco' })).not.toBeInTheDocument(),
      { timeout: SAVE_WAIT_MS },
    )
    expect(sentBody(api)).toEqual({
      assetId: SERVER, threat: 'Ransomware no servidor', vulnerability: null, likelihood: 2, impact: 3, treatment: 'mitigate', ownerId: null,
      acceptanceJustification: null, plainLanguage: null, actionIds: [ACT_MFA], proposedActions: [],
      description: null, reviewMonths: null, residualLikelihood: null, residualImpact: null, exposureMinEur: null, exposureMaxEur: null, mitigationCostEur: null, mitigationDueOn: null,
    })
  }, SAVE_TEST_TIMEOUT_MS)

  it('shows the level the system will calculate', async () => {
    const { dialog } = await open()
    fireEvent.change(threat(dialog), { target: { value: 'Ransomware' } })
    next(dialog)
    expect(await within(dialog).findByText('Escolha a probabilidade e o impacto.')).toBeInTheDocument()
    expect(within(dialog).getByText('Escolha um nível. Cada um tem uma explicação curta.')).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('radio', { name: /Média/ }))
    fireEvent.click(within(dialog).getByRole('radio', { name: /^Alto/ }))
    expect(within(dialog).getByText('Média × Alto = Alto')).toBeInTheDocument()
    expect(within(dialog).getByText('Regra: probabilidade × impacto = 2 × 3 = 6')).toBeInTheDocument()
    expect(within(dialog).queryByText('Escolha um nível. Cada um tem uma explicação curta.')).not.toBeInTheDocument()
  })

  it('chooses the owner among the organization\'s people', async () => {
    const { dialog, api } = await open()
    await toLastStep(dialog)
    fireEvent.click(within(dialog).getByRole('combobox', { name: /Responsável pelo risco/ }))
    fireEvent.click(await screen.findByRole('option', { name: 'Rui Santos' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Registar risco' }))
    await waitFor(() => expect(sentBody(api).ownerId).toBe(RUI))
  })

  it('puts the server\'s errors next to their fields, on their step', async () => {
    const refusal = new ApiError(422, '/risk-assets/risks', undefined, {
      code: 'VALIDATION_FAILED', detail: 'Há dados por corrigir.',
      errors: [{ field: 'threat', message: 'Use no máximo 200 caracteres.' }, { field: 'ownerId', message: 'Escolha uma pessoa da organização.' }],
    })
    const { dialog } = await open(undefined, fakeApi(routes(refusal)))
    await toLastStep(dialog)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Registar risco' }))

    expect(await within(dialog).findByText('Use no máximo 200 caracteres.')).toBeInTheDocument()
    expect(within(dialog).getByText(/Passo 1 de 3/)).toBeInTheDocument()
    fireEvent.change(threat(dialog), { target: { value: 'Mais curto' } })
    next(dialog)
    await within(dialog).findByText(/Passo 2 de 3/)
    next(dialog)
    expect(await within(dialog).findByText('Escolha uma pessoa da organização.')).toBeInTheDocument()
  })

  it('shows a message for an error no field can fix', async () => {
    const refusal = new ApiError(503, '/risk-assets/risks', undefined, { code: 'IDENTITY_UNAVAILABLE', detail: 'Tente novamente dentro de alguns minutos.' })
    const { dialog } = await open(undefined, fakeApi(routes(refusal)))
    await toLastStep(dialog)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Registar risco' }))
    expect(await within(dialog).findByText('Tente novamente dentro de alguns minutos.')).toBeInTheDocument()
  })

  it('asks before throwing away what was written', async () => {
    const { dialog } = await open()
    fireEvent.change(threat(dialog), { target: { value: 'Ransomware' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }))

    const confirm = await screen.findByRole('dialog', { name: 'Descartar o novo risco?' })
    fireEvent.click(within(confirm).getByRole('button', { name: 'Continuar a editar' }))
    expect(threat(dialog)).toHaveValue('Ransomware')

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }))
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Descartar o novo risco?' })).getByRole('button', { name: 'Descartar' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Novo risco' })).not.toBeInTheDocument())
  })

  it('closes at once when nothing was written', async () => {
    const { dialog, router } = await open(`/portfolio/acme/risks?new=1&asset=${ERP}`)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(router.state.location.search).toBe('')
  })

  it('goes back to a step to change it', async () => {
    const { dialog } = await open()
    await toLastStep(dialog)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Alterar' }))
    expect(threat(dialog)).toHaveValue('  Ransomware no servidor  ')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Seguinte' }))
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Voltar' }))
    expect(await within(dialog).findByText(/Passo 1 de 3/)).toBeInTheDocument()
  })

  it('asks for a roadmap action to mitigate, suggested ones first', async () => {
    const { dialog, api } = await open(`/portfolio/acme/risks?new=1&asset=${SERVER}`)
    await toLastStep(dialog)
    fireEvent.click(within(dialog).getByRole('radio', { name: /Mitigar/ }))
    const group = await within(dialog).findByRole('group', { name: 'Ações do roadmap que mitigam este risco' })
    const boxes = await within(group).findAllByRole('checkbox')
    // A server: MFA and backups are suggested, then the planned order.
    expect(boxes.map((b) => b.closest('div')?.textContent)).toEqual([
      expect.stringContaining('Ativar dois fatores'),
      expect.stringContaining('Fazer e testar cópias'),
      expect.stringContaining('Aprovar a Política'),
    ])
    expect(within(group).getAllByText(/sugerida para este ativo/)).toHaveLength(2)
    expect(within(group).getByText(/sem prazo/)).toBeInTheDocument()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Registar risco' }))
    expect(await within(dialog).findByText('Para mitigar, ligue pelo menos uma ação do roadmap (ou proponha uma nova).'))
      .toBeInTheDocument()
    expect(api.mock.calls.some(([p, init]) => p === '/risk-assets/risks' && (init as RequestInit | undefined)?.method === 'POST'))
      .toBe(false)
  })

  it('proposes a new action that is sent with the risk, not before (alinha#239)', async () => {
    const api = fakeApi(routes())
    const { dialog } = await open(`/portfolio/acme/risks?new=1&asset=${SERVER}`, api)
    await toLastStep(dialog)
    fireEvent.click(within(dialog).getByRole('radio', { name: /Mitigar/ }))
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Propor nova ação' }))
    const input = within(dialog).getByRole('textbox', { name: /Nova ação para o roadmap/ })
    fireEvent.change(input, { target: { value: 'abc' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Propor ação' }))
    expect(await within(dialog).findByText('Descreva a ação em poucas palavras.')).toBeInTheDocument()

    fireEvent.change(input, { target: { value: 'Isolar as cópias de segurança da rede' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Propor ação' }))
    expect(within(dialog).getByRole('checkbox', { name: /Isolar as cópias de segurança da rede/ })).toBeChecked()
    expect(api.mock.calls.some(([path]) => path === '/assessment/roadmap/actions')).toBe(false)

    // The same title in another case is the same action.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Propor nova ação' }))
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Nova ação para o roadmap/ }),
      { target: { value: 'ISOLAR as cópias de segurança da rede' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Propor ação' }))
    expect(within(dialog).getByText('Já propôs esta ação.')).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }))

    fireEvent.click(within(dialog).getByRole('button', { name: 'Registar risco' }))
    await waitFor(() => expect(sentBody(api).proposedActions).toEqual(['Isolar as cópias de segurança da rede']))
    expect(sentBody(api).actionIds).toEqual([])
  })

  it('a proposal can be taken back before saving', async () => {
    const { dialog } = await open(`/portfolio/acme/risks?new=1&asset=${SERVER}`, fakeApi(routes()))
    await toLastStep(dialog)
    fireEvent.click(within(dialog).getByRole('radio', { name: /Mitigar/ }))
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Propor nova ação' }))
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Nova ação para o roadmap/ }),
      { target: { value: 'Isolar as cópias de segurança da rede' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Propor ação' }))

    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Isolar as cópias de segurança da rede/ }))

    expect(within(dialog).queryByRole('checkbox', { name: /Isolar as cópias de segurança da rede/ })).not.toBeInTheDocument()
  })

  it('cannot mitigate before the organization has a roadmap', async () => {
    const noRoadmap = new ApiError(404, '/assessment/roadmap', undefined, { code: 'ROADMAP_NOT_FOUND', detail: 'x' })
    const { dialog } = await open(undefined, fakeApi({ ...routes(), '/assessment/roadmap': noRoadmap }))
    await toLastStep(dialog)
    fireEvent.click(within(dialog).getByRole('radio', { name: /Mitigar/ }))
    expect(await within(dialog).findByText(/Ainda não há roadmap para esta organização/)).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: 'Propor nova ação' })).not.toBeInTheDocument()
  })
})
