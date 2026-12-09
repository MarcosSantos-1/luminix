'use client'

import { Button, Switch } from '@heroui/react'
import { EyeOff } from 'lucide-react'
import { useState } from 'react'
import { showToast } from '@/components/ui/toast-notice'
import { QuickModal } from '../quick-modal'
import { ClinicApiError, type ClinicApi } from '../settings/clinic-api'
import { dateBr } from './format'
import { apiMessage, type Piece } from './marketing-engine-model'

/** "Disponível até…" / "Ativo há…": the two facts the owner asks about a banner. */
export function bannerFacts(piece: Piece) {
  const until = piece.bannerUntil ? dateBr(piece.bannerUntil) : null
  const days = piece.activeDays
  return {
    until: !until
      ? null
      : piece.archived
        ? `Arquivado: valeu até ${until}`
        : `Disponível até ${until}, 23h59`,
    active:
      piece.appBanner !== 'approved' || days == null || piece.archived
        ? null
        : days === 0
          ? 'Ativo desde hoje'
          : `Ativo há ${days} ${days === 1 ? 'dia' : 'dias'}`,
  }
}

/**
 * Whether the clients see the banner. Turning it on is immediate; turning it off asks first,
 * saying what they stop seeing.
 */
export function BannerSwitch({
  api,
  piece,
  alone,
  onChanged,
}: {
  api: ClinicApi
  piece: Piece
  /** No other banner of this rental day stays on the app. */
  alone: boolean
  onChanged: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)
  const on = piece.appBanner === 'approved'

  async function decide(approved: boolean) {
    setBusy(true)
    try {
      await api.post(`marketing/ai/app-banners/${piece.id}`, { approved })
      showToast(
        approved
          ? 'Banner no app das clientes. Aparece em cerca de um minuto.'
          : 'Banner fora da vista das clientes.',
      )
      setAsking(false)
      onChanged()
    } catch (reason) {
      showToast(apiMessage(reason instanceof ClinicApiError ? reason.message : ''), 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Switch
        className="mk-banner-switch"
        isSelected={on}
        isDisabled={busy}
        onChange={(value) => (value ? void decide(true) : setAsking(true))}
        aria-label="Clientes veem este banner"
      >
        <Switch.Content>
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
          <span>{on ? 'Clientes veem' : 'Escondido das clientes'}</span>
        </Switch.Content>
      </Switch>
      {asking ? (
        <QuickModal
          isOpen
          size="md"
          className="mk-modal"
          onOpenChange={(open) => !open && setAsking(false)}
          title="Tirar este banner da vista das clientes?"
          footer={
            <>
              <Button variant="secondary" onPress={() => setAsking(false)}>
                Manter no app
              </Button>
              <Button className="mkg-danger" isDisabled={busy} onPress={() => void decide(false)}>
                <EyeOff size={15} aria-hidden /> {busy ? 'Tirando…' : 'Tirar agora'}
              </Button>
            </>
          }
        >
          <div className="mk-form" role="alert">
            {piece.rentalBanner && piece.bannerUntil ? (
              <>
                <p>
                  Este é um banner de locação. Ele fica no app até as 23h59 de{' '}
                  <strong>{dateBr(piece.bannerUntil)}</strong> e depois vai sozinho para Arquivados.
                </p>
                <p>
                  {alone ? (
                    <>
                      Tirando agora, <strong>nenhum banner vai avisar as clientes</strong> do dia{' '}
                      {dateBr(piece.bannerUntil)} da locação.
                    </>
                  ) : (
                    'Outro banner desta data continua no app.'
                  )}
                </p>
              </>
            ) : (
              <p>
                As clientes deixam de ver este banner no app e na área da cliente.
                {piece.bannerUntil ? ` Ele valeria até ${dateBr(piece.bannerUntil)}.` : ''}
              </p>
            )}
            <p className="mk-muted">Dá para ligar de novo enquanto a data não passar.</p>
          </div>
        </QuickModal>
      ) : null}
    </>
  )
}
