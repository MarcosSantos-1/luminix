'use client'

import { Button, Card, Switch } from '@heroui/react'
import { ChevronRight, RectangleHorizontal } from 'lucide-react'
import { useState } from 'react'
import { showToast } from '@/components/ui/toast-notice'
import { ClinicApiError, useClinicResource, type ClinicApi } from '../settings/clinic-api'
import { dateBr } from './format'
import { apiMessage } from './marketing-engine-model'

type AppBanner = {
  id: string
  title: string
  status: 'pending' | 'approved' | 'removed'
  endsOn: string | null
  thumbUrl: string | null
}

/** Início: which banners clients see in the app and client area. Several can be on at once. */
export function HomeAppBanners({ api, onManage }: { api: ClinicApi; onManage: () => void }) {
  const list = useClinicResource<{ canManage: boolean; banners: AppBanner[] }>(
    api,
    'marketing/ai/app-banners',
  )
  const [busy, setBusy] = useState<string>()
  const data = list.data
  if (!data) return null
  const live = data.banners.filter((item) => item.status === 'approved').length

  async function toggle(banner: AppBanner, approved: boolean) {
    setBusy(banner.id)
    try {
      await api.post(`marketing/ai/app-banners/${banner.id}`, { approved })
      showToast(approved ? 'Banner no ar.' : 'Banner desligado.')
      list.reload()
    } catch (reason) {
      showToast(apiMessage(reason instanceof ClinicApiError ? reason.message : ''), 'error')
    } finally {
      setBusy(undefined)
    }
  }

  return (
    <Card className="manager-panel home-app-banners">
      <Card.Header className="manager-panel-heading">
        <Card.Title>
          Banners no app{' '}
          <em>
            {live} {live === 1 ? 'ativo' : 'ativos'}
          </em>
        </Card.Title>
        <Button size="sm" variant="ghost" onPress={onManage}>
          Gerenciar <ChevronRight size={15} aria-hidden />
        </Button>
      </Card.Header>
      <Card.Content>
        {data.banners.length ? (
          <ul>
            {data.banners.map((banner) => (
              <li key={banner.id} data-on={banner.status === 'approved' || undefined}>
                <span className="home-app-banner-art">
                  {banner.thumbUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element -- signed URL
                    <img src={banner.thumbUrl} alt="" loading="lazy" />
                  ) : (
                    <RectangleHorizontal size={22} aria-hidden />
                  )}
                </span>
                <div>
                  <span>
                    <strong>{banner.title}</strong>
                    <small>
                      {banner.status === 'approved' ? 'Aparecendo para as clientes' : 'Desligado'}
                      {banner.endsOn ? ` · até ${dateBr(banner.endsOn)}` : ''}
                    </small>
                  </span>
                  {data.canManage ? (
                    <Switch
                      aria-label={`Mostrar ${banner.title} no app`}
                      isSelected={banner.status === 'approved'}
                      isDisabled={busy === banner.id}
                      onChange={(value) => void toggle(banner, value)}
                    >
                      <Switch.Content>
                        <Switch.Control>
                          <Switch.Thumb />
                        </Switch.Control>
                      </Switch.Content>
                    </Switch>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="settings-muted">
            Nenhum banner ainda. Crie um em Marketing, no atalho “Banner do app”.
          </p>
        )}
      </Card.Content>
    </Card>
  )
}
