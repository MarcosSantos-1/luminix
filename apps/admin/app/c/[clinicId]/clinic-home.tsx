'use client'

import { Button, Card } from '@heroui/react'
import { updateProfile } from 'firebase/auth'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { signOut } from 'firebase/auth'
import { useCallback, useState } from 'react'
import { useClinic } from '@/components/clinic-workspace'
import { useStaff } from '@/components/staff-provider'
import { ManagerHome } from '@/components/manager/manager-home'
import { MediaLibrary } from '@/components/manager/media/media-library'
import { HomeDashboard } from '@/components/manager/business/home-dashboard'
import { ServicesPanel } from '@/components/manager/business/services-panel'
import { FinancePanel } from '@/components/manager/business/finance-panel'
import { ReportsPanel } from '@/components/manager/business/reports-panel'
import { InventoryPanel } from '@/components/manager/business/inventory-panel'
import { MarketingPanel } from '@/components/manager/business/marketing-panel'
import { ClientsPanel } from '@/components/manager/sections/clients-panel'
import { AgendaPanel } from '@/components/manager/sections/agenda-panel'
import { ClinicSettings } from '@/components/manager/sections/clinic-settings'
import { useClinicApi } from '@/components/manager/settings/clinic-api'
import { GiftAccess } from '@/components/payments/gift-pix-card'
import { ReceiptsLink } from '@/components/payments/receipts-link'
import type { SearchFocus } from '@/components/manager/workspace/workspace-signals'
import { allowedSections, allowedSettings } from '@/lib/access'
import { getFirebaseAuth } from '@/lib/firebase'
import '@/app/dashboard/manager.css'
import '@/components/ui/scrollbar.css'

export function ClinicHome({
  initialSection,
  initialSettingsTab,
  welcome,
}: {
  initialSection: string
  initialSettingsTab?: string
  welcome: boolean
}) {
  const { clinic, permissions, access } = useClinic()
  const staff = useStaff()
  const router = useRouter()
  const [logoutError, setLogoutError] = useState('')
  const [signingOut, setSigningOut] = useState(false)
  const canManageSettings = permissions.includes('settings:manage')
  const active = clinic.status === 'active'
  const user = staff.user
  const api = useClinicApi(clinic.id)
  const getPublicUrl = useCallback(
    async (signal: AbortSignal) => {
      if (!user || !canManageSettings) return null
      const response = await fetch(`/api/clinics/${clinic.id}/publication`, {
        headers: { authorization: `Bearer ${await user.getIdToken()}` },
        cache: 'no-store',
        signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
      })
      if (!response.ok) return null
      const data: { publication: { status: string; slug: string; enabled: boolean } } =
        await response.json()
      return data.publication.status === 'active' && data.publication.enabled
        ? `https://luminix.beauty/c/${encodeURIComponent(data.publication.slug)}`
        : null
    },
    [clinic.id, canManageSettings, user],
  )
  async function logout() {
    setSigningOut(true)
    setLogoutError('')
    try {
      await signOut(getFirebaseAuth())
      router.replace('/login')
    } catch {
      setLogoutError('Não foi possível sair. Tente novamente.')
      setSigningOut(false)
    }
  }
  const sections = allowedSections(permissions)
  const settingsTabs = allowedSettings(permissions)
  return (
    <ManagerHome
      key={`${staff.user?.uid}/${clinic.id}`}
      clinicName={clinic.name}
      trialEndsAt={clinic.trial_ends_at}
      access={access}
      canPay={permissions.includes('settings:manage')}
      userName={staff.user?.displayName || 'Gestor'}
      userEmail={staff.user?.email || undefined}
      onAccountSaved={async (name) => {
        if (staff.user) await updateProfile(staff.user, { displayName: name })
      }}
      workspace={
        active
          ? { api, clinicId: clinic.id, canAudit: permissions.includes('audit:read') }
          : undefined
      }
      onLogout={() => void logout()}
      signingOut={signingOut}
      logoutError={logoutError}
      canManageSettings={canManageSettings}
      sections={sections}
      settingsTabs={settingsTabs}
      messages={
        user && (active || welcome)
          ? {
              welcome,
              scope: active ? `${user.uid}/${clinic.id}` : undefined,
              getPublicUrl: active && canManageSettings ? getPublicUrl : undefined,
            }
          : undefined
      }
      shareCode={clinic.share_code ?? null}
      initialSection={initialSection}
      initialSettingsTab={initialSettingsTab}
      paymentsAction={
        canManageSettings ? (
          <>
            <ReceiptsLink
              api={api}
              href={`/c/${clinic.share_code || clinic.id}/recebimentos`}
              className="manager-receipts-link"
            />
            <GiftAccess api={api} setupHref={`/c/${clinic.share_code || clinic.id}/recebimentos`} />
          </>
        ) : undefined
      }
      media={
        permissions.includes('media:read')
          ? (incoming, focus) => (
              <MediaLibrary clinicId={clinic.id} incoming={incoming} focus={focus} />
            )
          : undefined
      }
      panels={{
        agenda: ({ createSignal, go }) => (
          <AgendaPanel
            clinicId={clinic.id}
            createSignal={createSignal}
            onOpenClient={(client) => go({ section: 'clientes', query: client.name })}
          />
        ),
        clientes: ({ createSignal, focus, go }) => (
          <ClientsPanel
            clinicId={clinic.id}
            clinicName={clinic.name}
            createSignal={createSignal}
            focus={focus}
            onOpenPhotos={
              permissions.includes('media:read')
                ? (client) => go({ section: 'midia', tab: 'client', query: client.id })
                : undefined
            }
          />
        ),
        ...(active
          ? {
              inicio: ({ navigate, go, focus }) => (
                <HomeDashboard
                  clinicId={clinic.id}
                  sections={sections}
                  overdueFocus={focus?.overdue ? focus.nonce : undefined}
                  onNavigate={navigate}
                  onGo={go}
                  onOpenClient={(client) => go({ section: 'clientes', query: client.name })}
                />
              ),
              servicos: ({ createSignal, navigate, focus, go }) => (
                <ServicesPanel
                  canSellPackages={
                    permissions.includes('client:manage') && permissions.includes('client:read')
                  }
                  clinicId={clinic.id}
                  createSignal={createSignal}
                  focus={focus}
                  onOpenTeam={() => navigate('Equipe e horários')}
                  onOpenMarketing={(promotionId) =>
                    go({ section: 'marketing', tab: 'promotions', query: promotionId })
                  }
                  clinicName={clinic.name}
                />
              ),
              ...(permissions.includes('finance:manage')
                ? {
                    financeiro: ({
                      createSignal,
                      tourOpen,
                    }: {
                      createSignal: number
                      tourOpen: boolean
                    }) => (
                      <FinancePanel
                        clinicId={clinic.id}
                        createSignal={createSignal}
                        tourOpen={tourOpen}
                      />
                    ),
                    relatorios: () => <ReportsPanel clinicId={clinic.id} />,
                  }
                : {}),
              ...(permissions.includes('inventory:manage')
                ? {
                    estoque: ({
                      createSignal,
                      focus,
                    }: {
                      createSignal: number
                      focus: SearchFocus | null
                    }) => (
                      <InventoryPanel
                        clinicId={clinic.id}
                        createSignal={createSignal}
                        focus={focus}
                      />
                    ),
                  }
                : {}),
              marketing: ({ navigate, focus, tourOpen, go }) => (
                <MarketingPanel
                  clinicId={clinic.id}
                  clinicName={clinic.name}
                  onOpen={navigate}
                  focus={focus}
                  tourOpen={tourOpen}
                  onNewPackage={() => go({ section: 'servicos', tab: 'new-package' })}
                />
              ),
            }
          : {}),
      }}
      settings={
        sections.includes('configuracoes')
          ? (tab, open) => (
              <ClinicSettings
                tab={tab}
                onOpen={open}
                clinic={clinic}
                shareCode={clinic.share_code ?? null}
                canContinueOnboarding={permissions.includes('onboarding:manage')}
                canReadOnboarding={permissions.includes('onboarding:manage')}
                permissions={permissions}
                ownName={staff.user?.displayName ?? ''}
              />
            )
          : undefined
      }
      banner={
        clinic.status === 'draft' ? (
          <Card className="manager-panel manager-onboarding-banner">
            <Card.Title>Conclua a configuração da sua clínica</Card.Title>
            <p>Seu rascunho está salvo. Continue de onde parou.</p>
            {permissions.includes('onboarding:manage') && (
              <Link href={`/c/${clinic.share_code || clinic.id}/onboarding`} className="underline">
                Continuar onboarding →
              </Link>
            )}
          </Card>
        ) : undefined
      }
      profile={
        <div className="manager-account">
          <p>{staff.user?.displayName || 'Sua conta'}</p>
          <p>{staff.user?.email}</p>
          <Button variant="secondary" onPress={staff.refresh}>
            Atualizar acesso
          </Button>
          {logoutError && <p role="alert">{logoutError}</p>}
        </div>
      }
    />
  )
}
