import { Sparkles } from 'lucide-react'
import './tour-safe-note.css'

/** Aviso dentro de uma janela aberta pelo tour: pode testar à vontade, nada é salvo. */
export function TourSafeNote({ children }: { children?: React.ReactNode }) {
  return (
    <p className="tour-safe-note" role="status">
      <Sparkles size={16} aria-hidden />
      <span>
        <strong>Modo tour:</strong>{' '}
        {children ?? 'pode testar à vontade. Nada do que você mudar aqui será salvo.'}
      </span>
    </p>
  )
}
