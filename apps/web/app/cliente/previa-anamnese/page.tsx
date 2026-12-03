import type { Metadata } from 'next'
import { AnamnesisPreviewScreen } from './preview-screen'
import { editorOrigins } from '../../../lib/editor-origins'

export const metadata: Metadata = { title: 'Prévia da ficha' }

/** The real wizard, framed by the admin to show each screen as the client sees it. */
export default function Page() {
  return <AnamnesisPreviewScreen origins={editorOrigins()} />
}
