'use client'

import { Button, Spinner } from '@heroui/react'
import { useState } from 'react'
import { showToast } from '@/components/ui/toast-notice'
import { TextAreaField } from '@/components/ui/fields'
import { QuickModal } from '../quick-modal'
import { ClinicApiError, useClinicResource, type ClinicApi } from '../settings/clinic-api'

type Target = 'feed' | 'story'
export type InstagramStatus = {
  available: boolean
  username: string | null
  expired: boolean
  published: { generationId: string; target: Target }[]
}
const path = 'marketing/ai/instagram'

const problems: Record<string, string> = {
  'Instagram connection expired': 'A conexão com o Instagram venceu. Conecte de novo.',
  'Instagram refused the request': 'O Instagram recusou a publicação. Confira a conta e a legenda.',
  'Instagram unavailable': 'O Instagram não respondeu. Tente de novo em instantes.',
  'Instagram did not confirm':
    'O Instagram não confirmou. Olhe o perfil antes de publicar de novo, para não repetir.',
  'Publication already sent': 'Esta peça acabou de ser enviada. Olhe o perfil antes de repetir.',
}
const problem = (error: unknown) =>
  (error instanceof ClinicApiError && problems[error.message]) ||
  'Não foi possível falar com o Instagram agora.'

export function InstagramGlyph({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden
    >
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.2" cy="6.8" r="0.6" fill="currentColor" />
    </svg>
  )
}

function useConnect(api: ClinicApi) {
  const [busy, setBusy] = useState(false)
  const connect = async () => {
    setBusy(true)
    try {
      const { url } = await api.post<{ url: string }>(`${path}/connect`, {})
      window.location.assign(url)
    } catch (error) {
      showToast(problem(error), 'error')
      setBusy(false)
    }
  }
  return { busy, connect }
}

function NotAvailable() {
  return (
    <p>
      A ligação com o Instagram ainda está sendo liberada pelo Luminix. Enquanto isso, baixe a arte
      e publique pelo celular.
    </p>
  )
}

/** Next to "Criar com IA": connect, see which account is linked, or disconnect. */
export function InstagramButton({ api }: { api: ClinicApi }) {
  const status = useClinicResource<InstagramStatus>(api, path)
  const [open, setOpen] = useState(false)
  const { busy, connect } = useConnect(api)
  const data = status.data
  const linked = data?.username && !data.expired

  async function disconnect() {
    try {
      await api.post(`${path}/disconnect`, {})
      showToast('Instagram desconectado.')
      status.reload()
      setOpen(false)
    } catch (error) {
      showToast(problem(error), 'error')
    }
  }

  return (
    <>
      <Button variant="secondary" onPress={() => setOpen(true)}>
        <InstagramGlyph /> {linked ? `@${data.username}` : 'Conectar Instagram'}
      </Button>
      <QuickModal
        isOpen={open}
        onOpenChange={setOpen}
        title="Instagram"
        subtitle="Publique as artes direto daqui, sempre com a sua confirmação."
        footer={
          data?.username ? (
            <>
              <Button variant="secondary" onPress={() => void disconnect()}>
                Desconectar
              </Button>
              {data.expired ? (
                <Button isDisabled={busy} onPress={() => void connect()}>
                  Conectar de novo
                </Button>
              ) : null}
            </>
          ) : data?.available ? (
            <Button isDisabled={busy} onPress={() => void connect()}>
              <InstagramGlyph /> Entrar com o Instagram
            </Button>
          ) : null
        }
      >
        {!data ? (
          status.error ? (
            <p role="alert">{status.error}</p>
          ) : (
            <Spinner size="sm" aria-label="Carregando" />
          )
        ) : data.username ? (
          <p>
            {data.expired ? 'A conexão venceu para ' : 'Conectado como '}
            <strong>@{data.username}</strong>.
          </p>
        ) : data.available ? (
          <p>
            A conta precisa ser <strong>Comercial</strong> ou <strong>Criador de conteúdo</strong>.
            Você entra no próprio Instagram; o Luminix não vê a sua senha.
          </p>
        ) : (
          <NotAvailable />
        )}
      </QuickModal>
    </>
  )
}

/** Confirmation before a ready piece goes to the feed or the stories. */
export function InstagramPublishModal({
  api,
  generationId,
  format,
  imageUrl,
  caption: initial,
  onClose,
}: {
  api: ClinicApi
  generationId: string
  format: string
  imageUrl: string
  caption: string
  onClose: () => void
}) {
  const status = useClinicResource<InstagramStatus>(api, path)
  const [target, setTarget] = useState<Target>(format === 'story' ? 'story' : 'feed')
  const [caption, setCaption] = useState(initial.slice(0, 2200))
  // One key per confirmation: a repeated tap never posts twice.
  const [requestKey, setRequestKey] = useState(() => crypto.randomUUID())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { busy: connecting, connect } = useConnect(api)
  const data = status.data
  const linked = Boolean(data?.username && !data.expired)
  const already = data?.published.some(
    (item) => item.generationId === generationId && item.target === target,
  )

  async function publish() {
    setBusy(true)
    setError('')
    try {
      await api.post(`${path}/publish`, {
        generationId,
        target,
        requestKey,
        ...(target === 'feed' ? { caption } : {}),
      })
      showToast(target === 'feed' ? 'Publicado no feed.' : 'Publicado nos stories.')
      onClose()
    } catch (reason) {
      setError(problem(reason))
      setRequestKey(crypto.randomUUID())
      setBusy(false)
    }
  }

  return (
    <QuickModal
      isOpen
      onOpenChange={(open) => !open && !busy && onClose()}
      title="Publicar no Instagram"
      subtitle={linked ? `Na conta @${data!.username}` : undefined}
      footer={
        <>
          <Button variant="secondary" isDisabled={busy} onPress={onClose}>
            Cancelar
          </Button>
          {linked ? (
            <Button isDisabled={busy} onPress={() => void publish()}>
              {busy ? 'Publicando…' : already ? 'Publicar de novo' : 'Publicar agora'}
            </Button>
          ) : data?.available ? (
            <Button isDisabled={connecting} onPress={() => void connect()}>
              Conectar Instagram
            </Button>
          ) : null}
        </>
      }
    >
      {!data ? (
        status.error ? (
          <p role="alert">{status.error}</p>
        ) : (
          <Spinner size="sm" aria-label="Carregando" />
        )
      ) : !linked ? (
        data.available ? (
          <p>Conecte o Instagram do espaço para publicar daqui.</p>
        ) : (
          <NotAvailable />
        )
      ) : (
        <div className="mk-ig">
          {/* eslint-disable-next-line @next/next/no-img-element -- signed preview */}
          <img src={imageUrl} alt="Prévia da publicação" />
          <div role="radiogroup" aria-label="Onde publicar">
            {format !== 'story' ? (
              <Button
                variant={target === 'feed' ? undefined : 'secondary'}
                aria-pressed={target === 'feed'}
                onPress={() => setTarget('feed')}
              >
                Feed
              </Button>
            ) : null}
            <Button
              variant={target === 'story' ? undefined : 'secondary'}
              aria-pressed={target === 'story'}
              onPress={() => setTarget('story')}
            >
              Stories
            </Button>
          </div>
          {target === 'feed' ? (
            <TextAreaField
              label="Legenda"
              rows={4}
              maxLength={2200}
              value={caption}
              onChange={setCaption}
            />
          ) : (
            <p>Stories saem sem legenda: vai só a imagem.</p>
          )}
          {already ? <p>Esta peça já foi publicada aí.</p> : null}
        </div>
      )}
      {error ? (
        <p className="apt-error" role="alert">
          {error}
        </p>
      ) : null}
    </QuickModal>
  )
}
