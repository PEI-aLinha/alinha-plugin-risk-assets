import { useId, useState, type ReactNode } from 'react'
import { HelpCircle } from 'lucide-react'

/** Plain-language explanations of the risk terms (prototype glossary), shown next to their field. */
export const GLOSSARY = {
  ativo: {
    term: 'Ativo',
    short: 'Tudo aquilo de que a empresa depende para trabalhar e que pode falhar ou ser atacado: servidores, programas, equipamentos, serviços na cloud.',
    example: 'O ERP de faturação, o servidor de produção, os portáteis da administração.',
  },
  ameaca: {
    term: 'Ameaça',
    short: 'O acontecimento que causa o problema: um ataque, uma avaria, um erro humano.',
    example: 'Um ransomware cifrar o servidor de produção.',
  },
} as const

/**
 * A field with an "O que é?" button that shows the term's explanation below it (a disclosure: keyboard and screen
 * readers work as usual). The button sits outside the field's label, so the control's name stays just the label.
 */
export function WithHelp({ term, children }: { term: keyof typeof GLOSSARY; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const entry = GLOSSARY[term]
  return (
    <div className="relative">
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}
        className="absolute right-0 top-0 inline-flex items-center gap-1 rounded-[3px] text-[0.8125rem] text-muted underline decoration-line decoration-dotted underline-offset-[3px] hover:text-ink hover:decoration-brand">
        O que é?
        <HelpCircle className="size-3.5" aria-hidden />
      </button>
      {children}
      {open && (
        <div id={id} className="mt-2 rounded-[12px] border border-line-soft bg-paper-soft p-3.5">
          <p className="text-[0.9375rem] font-bold text-ink">{entry.term}</p>
          <p className="mt-1 text-[0.8125rem] text-ink-soft">{entry.short}</p>
          <p className="mt-1.5 text-[0.75rem] text-ink-soft"><span className="font-bold text-ink">Exemplo: </span>{entry.example}</p>
        </div>
      )}
    </div>
  )
}
