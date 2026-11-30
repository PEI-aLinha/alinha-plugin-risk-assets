import { Button, Modal } from '@alinha/ui'

/** Asks before closing a form with unsaved changes. */
export function DiscardDialog({ open, what, onKeep, onDiscard }: { open: boolean; what: string; onKeep: () => void; onDiscard: () => void }) {
  return (
    <Modal open={open} onOpenChange={(o) => !o && onKeep()} title={`Descartar ${what}?`}
      description="O que escreveu ainda não foi guardado e vai perder-se."
      footer={(
        <>
          <Button variant="secondary" onClick={onKeep}>Continuar a editar</Button>
          <Button variant="danger" onClick={onDiscard}>Descartar</Button>
        </>
      )} />
  )
}
