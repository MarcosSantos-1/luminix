'use client'

import { Button } from '@heroui/react'
import { Palette } from 'lucide-react'
import { useState } from 'react'
import { ThemePicker, useSpaceTheme } from '@/components/space-theme'
import { useStaff } from '@/components/staff-provider'
import { showToast } from '@/components/ui/toast-notice'
import { spaceThemes, type SpaceTheme } from '@/lib/space-theme'
import { QuickModal } from '../quick-modal'
import type { ClinicApi } from './clinic-api'
import { HelpTip } from './settings-kit'

/**
 * Tema do espaço: a base de tudo (painel, site, área do cliente e artes). O que já foi
 * personalizado em cada lugar fica como está quando o tema muda.
 */
export function SpaceThemeField({ api, disabled }: { api: ClinicApi; disabled?: boolean }) {
  const staff = useStaff()
  const { theme, setTheme } = useSpaceTheme()
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const current = spaceThemes.find((item) => item.id === theme) ?? spaceThemes[0]

  async function change(next: SpaceTheme) {
    if (saving || next === theme) return
    setSaving(true)
    const previous = theme
    setTheme(next)
    try {
      await api.put('theme', { theme: next })
      staff.refresh()
      showToast('Tema do espaço salvo.')
    } catch {
      setTheme(previous)
      showToast('Não foi possível salvar o tema. Tente de novo.', 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="settings-field">
      <span className="settings-field-label">
        <label>Tema do espaço</label>
        <HelpTip title="O que o tema muda?">
          É a base do painel, do site, da área do cliente e das artes do Marketing. Se você já
          personalizou as cores de algum deles, ele continua como você deixou.
        </HelpTip>
      </span>
      <div className="settings-theme-row">
        <span className="settings-theme-current">
          <span
            className="settings-theme-swatch"
            style={{
              background: `linear-gradient(135deg, ${current.dark} 50%, ${current.light} 50%)`,
            }}
            aria-hidden
          />
          {current.label}
        </span>
        <Button size="sm" variant="secondary" isDisabled={disabled} onPress={() => setOpen(true)}>
          <Palette size={15} aria-hidden /> Trocar
        </Button>
      </div>
      <QuickModal
        isOpen={open}
        size="lg"
        onOpenChange={setOpen}
        title="Tema do espaço"
        subtitle="Vale para o painel e é o ponto de partida do site, da área do cliente e das artes."
        footer={
          <Button variant="secondary" onPress={() => setOpen(false)}>
            Fechar
          </Button>
        }
      >
        <ThemePicker value={theme} disabled={saving} onChange={(next) => void change(next)} />
        <p className="settings-muted">
          O que você já personalizou (cores do site, da área do cliente ou das artes) não muda.
        </p>
      </QuickModal>
    </div>
  )
}
