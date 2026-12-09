'use client'

import { Button, toast } from '@heroui/react'
import {
  Camera,
  Flower2,
  Gem,
  Heart,
  Leaf,
  Loader2,
  PenTool,
  Scissors,
  Shapes,
  Sparkles,
  Star,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useClinic } from '@/components/clinic-workspace'
import { useStaff } from '@/components/staff-provider'
import { aiFile, askOnboardingAi, readDataUrl } from '@/lib/onboarding-ai'
import { spaceTheme, spaceThemes, type SpaceTheme } from '@/lib/space-theme'
import { BlurDialog } from './ui'

const icons = [
  { id: 'flor', label: 'Flor', icon: Flower2 },
  { id: 'brilho', label: 'Brilho', icon: Sparkles },
  { id: 'tesoura', label: 'Tesoura', icon: Scissors },
  { id: 'folha', label: 'Folha', icon: Leaf },
  { id: 'coracao', label: 'Coração', icon: Heart },
  { id: 'joia', label: 'Joia', icon: Gem },
  { id: 'estrela', label: 'Estrela', icon: Star },
  { id: 'caneta', label: 'Traço', icon: PenTool },
] as const

/** White 1024 square: the logo standard, whatever the source. */
async function whiteSquare(source: string, margin: number, clean: boolean): Promise<File> {
  const image = new Image()
  image.src = source
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1024
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Seu navegador não conseguiu preparar a imagem.')
  context.fillStyle = '#fff'
  context.fillRect(0, 0, 1024, 1024)
  const side = 1024 - margin * 2
  context.drawImage(image, margin, margin, side, side)
  if (clean) {
    // The model's white is often slightly grey: make the background really white.
    const pixels = context.getImageData(0, 0, 1024, 1024)
    const data = pixels.data
    for (let at = 0; at < data.length; at += 4)
      if (data[at]! > 242 && data[at + 1]! > 242 && data[at + 2]! > 242)
        data[at] = data[at + 1] = data[at + 2] = 255
    context.putImageData(pixels, 0, 0)
  }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('Seu navegador não conseguiu preparar a imagem.')
  return new File([blob], 'logo.png', { type: 'image/png' })
}

export type LogoStudioMode = 'photo' | 'icon' | 'missing' | null

/**
 * Logo without a ready file: photo of the sign or business card (AI) or an icon. Nothing is used
 * before the manager sees the result and confirms. Also the reminder when she moves on without one.
 */
export function LogoStudio({
  mode,
  onModeChange,
  theme,
  onUse,
  onSkip,
}: {
  mode: LogoStudioMode
  onModeChange: (mode: LogoStudioMode) => void
  theme: SpaceTheme | undefined
  onUse: (file: File) => Promise<void>
  /** Only on the reminder: move on without a logo. */
  onSkip: () => void
}) {
  const { clinic } = useClinic()
  const staff = useStaff()
  const camera = useRef<HTMLInputElement>(null)
  const [photo, setPhoto] = useState<File | null>(null)
  const [photoUrl, setPhotoUrl] = useState('')
  const [result, setResult] = useState('')
  const [icon, setIcon] = useState<(typeof icons)[number]['id']>('flor')
  const [busy, setBusy] = useState<'ai' | 'save' | null>(null)
  const request = useRef(0)
  const art = useRef<HTMLSpanElement>(null)
  const colors = spaceThemes.find((item) => item.id === spaceTheme(theme))!

  useEffect(
    () => () => {
      if (photoUrl) URL.revokeObjectURL(photoUrl)
    },
    [photoUrl],
  )

  function close() {
    request.current += 1
    setPhoto(null)
    setPhotoUrl('')
    setResult('')
    setBusy(null)
    onModeChange(null)
  }

  function pick(file: File | undefined) {
    if (camera.current) camera.current.value = ''
    if (!file) return
    request.current += 1
    setBusy(null)
    setPhoto(file)
    setPhotoUrl(URL.createObjectURL(file))
    setResult('')
    onModeChange('photo')
  }

  async function generate() {
    if (!photo || busy) return
    const current = ++request.current
    setBusy('ai')
    try {
      if (!staff.user) throw new Error('Sua sessão expirou. Entre novamente.')
      const { data, mime } = await aiFile(photo, 1600)
      const made = await askOnboardingAi<{ image: string; mime: string }>(
        clinic.id,
        await staff.user.getIdToken(),
        'logo-ai',
        { image: data, mime, theme: spaceTheme(theme) },
      )
      const file = await whiteSquare(`data:${made.mime};base64,${made.image}`, 0, true)
      const url = await readDataUrl(file)
      if (current === request.current) setResult(url)
    } catch (error) {
      if (current === request.current)
        toast.danger(error instanceof Error ? error.message : 'Não foi possível criar o logo.')
    } finally {
      if (current === request.current) setBusy(null)
    }
  }

  async function use(source: () => Promise<File>) {
    if (busy) return
    setBusy('save')
    try {
      await onUse(await source())
      close()
    } catch (error) {
      toast.danger(error instanceof Error ? error.message : 'Não foi possível salvar o logo.')
      setBusy(null)
    }
  }

  async function iconFile() {
    const svg = art.current?.querySelector('svg')
    if (!svg) throw new Error('Escolha um ícone.')
    const copy = svg.cloneNode(true) as SVGElement
    copy.setAttribute('width', '1024')
    copy.setAttribute('height', '1024')
    copy.setAttribute('stroke', colors.dark)
    const source = new XMLSerializer().serializeToString(copy)
    return whiteSquare(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(source)}`, 230, false)
  }

  const Chosen = icons.find((item) => item.id === icon)!.icon

  return (
    <>
      <input
        ref={camera}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        capture="environment"
        hidden
        onChange={(event) => pick(event.target.files?.[0])}
      />
      <div className="ob2-logo-extras">
        <Button className="ob2-quiet" variant="ghost" onPress={() => camera.current?.click()}>
          <Camera size={16} /> Criar com uma foto
        </Button>
        <Button className="ob2-quiet" variant="ghost" onPress={() => onModeChange('icon')}>
          <Shapes size={16} /> Usar um ícone
        </Button>
      </div>

      <BlurDialog
        isOpen={mode === 'missing'}
        onOpenChange={(open) => !open && onModeChange(null)}
        size="md"
        title="Seu espaço está sem logo"
        description="Tire uma foto do seu logotipo ou cartão de visita: nós criamos ou estilizamos o logo para você."
      >
        <Button className="ob2-cta" fullWidth onPress={() => camera.current?.click()}>
          <Camera size={18} /> Tirar foto do logo ou cartão
        </Button>
        <Button
          className="ob2-quiet"
          variant="ghost"
          fullWidth
          onPress={() => onModeChange('icon')}
        >
          <Shapes size={16} /> Usar um ícone como logo
        </Button>
        <Button className="ob2-quiet" variant="ghost" fullWidth onPress={onSkip}>
          Continuar sem logo
        </Button>
      </BlurDialog>

      <BlurDialog
        isOpen={mode === 'photo' && photo !== null}
        onOpenChange={(open) => !open && close()}
        size="md"
        title={result ? 'É esse o seu logo?' : 'Vamos criar um logo'}
        description={
          result
            ? 'Confira o nome letra por letra: a IA pode errar. Ele só é usado se você confirmar.'
            : `A IA vai criar um logo a partir da sua foto, com fundo branco e as cores do tema ${colors.label}. Você vê o resultado antes de usar.`
        }
        footer={
          result ? (
            <>
              <Button
                className="ob2-cta"
                fullWidth
                isDisabled={busy !== null}
                onPress={() => void use(() => whiteSquare(result, 0, false))}
              >
                {busy === 'save' ? 'Salvando…' : 'Usar este logo'}
              </Button>
              <Button
                className="ob2-quiet"
                variant="ghost"
                fullWidth
                isDisabled={busy !== null}
                onPress={() => void generate()}
              >
                {busy === 'ai' ? 'Criando outro…' : 'Tentar de novo'}
              </Button>
            </>
          ) : (
            <Button
              className="ob2-cta"
              fullWidth
              isDisabled={busy !== null}
              onPress={() => void generate()}
            >
              {busy === 'ai' ? <Loader2 className="ob2-upload-spinner" size={18} /> : null}
              {busy === 'ai' ? 'Criando seu logo… até 1 minuto' : 'Criar logo'}
            </Button>
          )
        }
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- local preview */}
        <img
          className="ob2-logo-result"
          src={result || photoUrl || undefined}
          alt={result ? 'Logo criado' : 'Sua foto'}
        />
        {result ? (
          <div className="ob2-logo-round">
            {/* eslint-disable-next-line @next/next/no-img-element -- local preview */}
            <img src={result} alt="" />
            <small>Assim ele aparece no app</small>
          </div>
        ) : null}
        <Button
          className="ob2-quiet"
          variant="ghost"
          fullWidth
          isDisabled={busy !== null}
          onPress={() => camera.current?.click()}
        >
          <Camera size={16} /> Trocar a foto
        </Button>
      </BlurDialog>

      <BlurDialog
        isOpen={mode === 'icon'}
        onOpenChange={(open) => !open && close()}
        size="md"
        title="Escolha um ícone"
        description="Ele vira seu logo, em fundo branco e na cor do tema. Dá para trocar depois."
        footer={
          <Button
            className="ob2-cta"
            fullWidth
            isDisabled={busy !== null}
            onPress={() => void use(iconFile)}
          >
            {busy === 'save' ? 'Salvando…' : 'Usar este ícone'}
          </Button>
        }
      >
        <span ref={art} className="ob2-logo-art" style={{ color: colors.dark }}>
          <Chosen size={96} strokeWidth={1.6} aria-hidden />
        </span>
        <div className="ob2-icon-grid">
          {icons.map(({ id, label, icon: Icon }) => (
            <Button
              key={id}
              className={icon === id ? 'ob2-icon-option is-selected' : 'ob2-icon-option'}
              variant="ghost"
              isIconOnly
              aria-label={label}
              aria-pressed={icon === id}
              onPress={() => setIcon(id)}
            >
              <Icon size={24} />
            </Button>
          ))}
        </div>
      </BlurDialog>
    </>
  )
}
