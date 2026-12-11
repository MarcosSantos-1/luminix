'use client'

import { Button } from '@heroui/react'
import { Layers, Pencil, Plus, Wand } from 'lucide-react'
import { useState } from 'react'
import { TextAreaField } from '@/components/ui/fields'
import { showToast } from '@/components/ui/toast-notice'
import { QuickModal } from '../quick-modal'
import { ClinicApiError, useClinicResource, type ClinicApi } from '../settings/clinic-api'
import { SettingsCard } from '../settings/settings-kit'
import type { Service } from './catalog-model'
import { money } from './format'
import { apiMessage, type FormatId } from './marketing-engine-model'
import { ArtStrip, FormatArts } from './marketing-format-arts'
import { promotionFormats, usePromotionArts, type PromotionArt } from './marketing-promotion-arts'
import { packageSummary, PackageEditor, type CatalogPackage } from './packages-tab'

/** One package opened for publicity: what it sells and its images, one box per place. */
export function PackageArtModal({
  api,
  item,
  services,
  arts,
  onClose,
  onEdit,
  onCreated,
}: {
  api: ClinicApi
  item: CatalogPackage
  services: Service[]
  arts: PromotionArt[]
  onClose: () => void
  onEdit?: () => void
  onCreated: () => void
}) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const summary = packageSummary(item, services)
  const live = item.status === 'active'
  const missing = promotionFormats.filter((format) => !arts.some((art) => art.format === format.id))

  async function create(formats: FormatId[]) {
    setBusy(true)
    try {
      await api.post('marketing/ai/campaigns', {
        requestKey: crypto.randomUUID(),
        objective: 'service',
        packageId: item.id,
        serviceId: null,
        formats,
        mode: 'integral',
        showContact: true,
        instructions: note.trim(),
      })
      showToast('Criando a imagem. Ela aparece aqui em cerca de um minuto.', 'info')
      onCreated()
    } catch (reason) {
      showToast(apiMessage(reason instanceof ClinicApiError ? reason.message : ''), 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <QuickModal
      isOpen
      size="lg"
      className="mk-modal"
      onOpenChange={(open) => !open && onClose()}
      title={item.name}
      subtitle={summary.composition}
      footer={
        <>
          {onEdit ? (
            <Button variant="secondary" onPress={onEdit}>
              <Pencil size={15} aria-hidden /> Editar pacote
            </Button>
          ) : null}
          {live && missing.length ? (
            <Button
              isDisabled={busy}
              onPress={() => void create(missing.map((format) => format.id))}
            >
              <Wand size={16} aria-hidden />
              {busy
                ? 'Enviando…'
                : missing.length === promotionFormats.length
                  ? 'Criar todos os formatos'
                  : `Criar os ${missing.length} que faltam`}
            </Button>
          ) : null}
        </>
      }
    >
      <div className="mk-form">
        <div className="promo-sheet">
          <header>
            <strong>{money(item.priceCents)}</strong>
            {summary.saving ? <span>{summary.saving}% mais barato que avulso</span> : null}
          </header>
        </div>
        <span className="mk-label">Imagens do pacote</span>
        <FormatArts
          name={item.name}
          arts={arts}
          canCreate={live}
          disabled={busy}
          onCreate={(formats) => void create(formats)}
        />
        {live ? (
          <TextAreaField
            label="Algum pedido para o visual? (opcional)"
            rows={2}
            maxLength={600}
            placeholder="Ex.: tom elegante, fundo claro"
            value={note}
            onChange={setNote}
          />
        ) : (
          <p className="mk-muted">Despause o pacote para criar a divulgação.</p>
        )}
      </div>
    </QuickModal>
  )
}

type Extras = { canManage: boolean; packages: CatalogPackage[] }

/** Marketing → Promoções: the packages, ready to be advertised or edited. */
export function PackagesSection({
  api,
  services,
  canCreate,
  onNewPackage,
}: {
  api: ClinicApi
  services: Service[]
  canCreate: boolean
  /** Goes to Serviços → Pacotes with the new package form open. */
  onNewPackage?: () => void
}) {
  const extras = useClinicResource<Extras>(api, 'catalog/extras')
  const arts = usePromotionArts(api)
  const [openedId, setOpenedId] = useState<string>()
  const [editing, setEditing] = useState<CatalogPackage>()
  const packages = extras.data?.packages ?? []
  const opened = packages.find((item) => item.id === openedId)
  const canEdit = extras.data?.canManage === true
  const sellable = services.filter(
    (service) => service.status === 'active' && service.priceType !== 'quote',
  )
  if (!extras.data) return null

  return (
    <>
      <SettingsCard
        icon={<Layers size={20} />}
        title="Pacotes"
        description="Crie a divulgação de cada pacote ou ajuste o que ele inclui."
        badge={
          canEdit && onNewPackage ? (
            <Button size="sm" onPress={onNewPackage}>
              <Plus size={15} aria-hidden /> Novo pacote
            </Button>
          ) : null
        }
      >
        {packages.length ? (
          <ul className="biz-grid">
            {packages.map((item) => {
              const summary = packageSummary(item, services)
              return (
                <li
                  key={item.id}
                  className={`biz-tile biz-promo-card${item.status === 'archived' ? ' is-muted' : ''}`}
                >
                  <div className="biz-tile-head">
                    <span className="biz-tile-icon" aria-hidden>
                      <Layers size={20} />
                    </span>
                    <div className="biz-tile-title">
                      <strong title={item.name}>{item.name}</strong>
                      <span className="biz-row-meta">
                        {item.status === 'archived' ? 'Pausado · ' : ''}
                        {summary.composition}
                      </span>
                    </div>
                    <div className="biz-price">
                      <strong>{money(item.priceCents)}</strong>
                    </div>
                  </div>
                  <ArtStrip arts={arts.artsOfPackage(item.id)} />
                  <div className="biz-tile-actions">
                    {canCreate ? (
                      <Button size="sm" onPress={() => setOpenedId(item.id)}>
                        <Wand size={15} aria-hidden /> Criar arte
                      </Button>
                    ) : null}
                    {canEdit ? (
                      <Button size="sm" variant="secondary" onPress={() => setEditing(item)}>
                        <Pencil size={14} aria-hidden /> Editar
                      </Button>
                    ) : null}
                  </div>
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="mk-muted">Nenhum pacote ainda.</p>
        )}
      </SettingsCard>
      {opened ? (
        <PackageArtModal
          api={api}
          item={opened}
          services={services}
          arts={arts.artsOfPackage(opened.id)}
          onClose={() => setOpenedId(undefined)}
          onEdit={
            canEdit
              ? () => {
                  setOpenedId(undefined)
                  setEditing(opened)
                }
              : undefined
          }
          onCreated={arts.reload}
        />
      ) : null}
      {editing ? (
        <PackageEditor
          key={editing.id}
          api={api}
          initial={editing}
          isNew={false}
          services={sellable}
          onClose={(message) => {
            setEditing(undefined)
            if (message) {
              showToast(message)
              extras.reload()
            }
          }}
        />
      ) : null}
    </>
  )
}
