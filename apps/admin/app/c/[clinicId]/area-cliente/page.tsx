import type { Metadata } from 'next'
import { ClientAreaEditorPage } from './client-area-editor-page'

export const metadata: Metadata = { title: 'Editar área do cliente · Luminix' }

export default function ClinicClientAreaEditorPage() {
  return <ClientAreaEditorPage />
}
