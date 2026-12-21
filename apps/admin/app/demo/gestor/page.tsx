import { notFound } from 'next/navigation'
import QASettings from '../../qa-settings-local/qa-client'

/** Painel do gestor com o espaço fictício "Aurora Lume Estética", para prints e vídeos. Só em desenvolvimento. */
export default async function DemoGestorPage({
  searchParams,
}: {
  searchParams: Promise<{ section?: string; tab?: string }>
}) {
  if (process.env.NODE_ENV !== 'development') notFound()
  const params = await searchParams
  return <QASettings view="settings" demo section={params.section ?? 'inicio'} tab={params.tab} />
}
