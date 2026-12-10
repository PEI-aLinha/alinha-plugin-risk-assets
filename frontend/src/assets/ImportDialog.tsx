import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Download } from 'lucide-react'
import { useHost } from '@alinha/plugin-sdk'
import { Button, Modal, Note, useToast } from '@alinha/ui'
import { downloadCsv } from '../risks/exportRisks'
import { assetTemplateCsv, planImport, type ImportError, type ImportPlan } from './assetCsv'
import { ASSET_KEYS, type CriticalService } from './types'

const TEMPLATE_FILE = 'modelo-inventario-ativos.csv'

interface Props {
  services: CriticalService[]
  onClose: () => void
}

/**
 * Imports assets from a CSV file: the file is read here, shown as "n ativos prontos, m linhas com erros", and only the
 * good lines are created, one request each (the API has no bulk endpoint; every create is audited by the server). A
 * line the server refuses (e.g. a name already in use) is listed, and the others stay created.
 */
export function ImportDialog({ services, onClose }: Props) {
  const { api } = useHost()
  const client = useQueryClient()
  const toast = useToast()
  const [plan, setPlan] = useState<ImportPlan | null>(null)
  const [failed, setFailed] = useState<ImportError[]>([])
  const [busy, setBusy] = useState(false)

  const pick = async (file: File | undefined) => {
    setFailed([])
    setPlan(file ? planImport(await file.text(), services) : null)
  }

  const run = async () => {
    if (!plan) return
    setBusy(true)
    const refused: ImportError[] = []
    for (const { line, input } of plan.rows) {
      try {
        await api('/risk-assets/assets', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) })
      } catch {
        refused.push({ line, message: `não foi possível criar "${input.name}" (talvez já exista um ativo com este nome).` })
      }
    }
    await client.invalidateQueries({ queryKey: ASSET_KEYS.assets })
    setBusy(false)
    const created = plan.rows.length - refused.length
    if (refused.length === 0) {
      toast.show(`${created} ${created === 1 ? 'ativo importado' : 'ativos importados'}`)
      onClose()
      return
    }
    toast.show(`${created} importados, ${refused.length} com erro.`, 'error')
    setFailed(refused)
    setPlan({ rows: [], errors: plan.errors })
  }

  const errors = [...(plan?.errors ?? []), ...failed]
  return (
    <Modal open onOpenChange={(o) => !o && !busy && onClose()} title="Importar ativos" width={600}
      description="Preencha o modelo numa folha de cálculo e guarde-o como CSV. Cada linha é um ativo."
      footer={(
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>Fechar</Button>
          <Button loading={busy} disabled={!plan || plan.rows.length === 0} onClick={() => void run()}>
            {plan && plan.rows.length > 0 ? `Importar ${plan.rows.length} ${plan.rows.length === 1 ? 'ativo' : 'ativos'}` : 'Importar'}
          </Button>
        </>
      )}>
      <div className="flex flex-col gap-4">
        <Button variant="secondary" size="sm" icon={<Download className="size-4" aria-hidden />}
          onClick={() => downloadCsv(TEMPLATE_FILE, assetTemplateCsv())}>
          Descarregar o modelo
        </Button>
        <label className="flex flex-col gap-1.5 text-sm font-bold">
          Ficheiro CSV
          <input type="file" accept=".csv,text/csv" onChange={(e) => void pick(e.target.files?.[0])}
            className="text-sm font-normal" />
        </label>
        {plan && plan.rows.length > 0 && <Note>{plan.rows.length} {plan.rows.length === 1 ? 'ativo pronto' : 'ativos prontos'} a importar.</Note>}
        {errors.length > 0 && (
          <div role="alert" className="flex flex-col gap-1 text-sm">
            <p className="font-bold">{errors.length === 1 ? '1 linha com problemas' : `${errors.length} linhas com problemas`}</p>
            <ul className="max-h-48 list-disc overflow-auto pl-5 text-ink-soft">
              {errors.map((e) => <li key={`${e.line}-${e.message}`}>Linha {e.line}: {e.message}</li>)}
            </ul>
          </div>
        )}
      </div>
    </Modal>
  )
}
