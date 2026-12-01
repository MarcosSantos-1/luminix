'use client'

import { Button } from '@heroui/react'
import { Check, Copy, Download, Laptop, Smartphone, TriangleAlert } from 'lucide-react'
import { useEffect, useState, useSyncExternalStore } from 'react'
import {
  browserLabel,
  browsersFor,
  detectDevice,
  installGuide,
  installPromptReady,
  listenForInstallPrompt,
  onInstallPromptChange,
  promptInstall,
  rememberInstallDismissed,
  type InstallBrowser,
  type InstallDevice,
  type InstallOs,
} from '@/lib/install-app'
import { rememberAppInstalled } from '@/lib/first-steps'
import { QuickModal } from './quick-modal'
import './install-app.css'

const osLabel: Record<InstallOs, string> = {
  ios: 'iPhone / iPad',
  android: 'Android',
  macos: 'Mac',
  windows: 'Windows',
  linux: 'Linux',
  other: 'Outro sistema',
}

/** The browser's own install button, when it offered one (Android/desktop Chrome, Edge…). */
function useInstallPrompt() {
  return useSyncExternalStore(onInstallPromptChange, installPromptReady, () => false)
}

/**
 * "Baixe o Luminix no celular": detects the phone/computer and the browser, then shows the
 * steps of that browser (switchable, in case we guessed wrong). Where the browser offers its
 * own install dialog, "Instalar agora" opens it. `debug` shows what was detected.
 */
export function InstallAppModal({
  isOpen,
  onClose,
  debug = false,
}: {
  isOpen: boolean
  onClose: (installed: boolean) => void
  debug?: boolean
}) {
  const [device, setDevice] = useState<InstallDevice | null>(null)
  const [os, setOs] = useState<InstallOs>('other')
  const [browser, setBrowser] = useState<InstallBrowser>('chrome')
  const [copied, setCopied] = useState(false)
  const [installed, setInstalled] = useState(false)
  const canPrompt = useInstallPrompt()

  useEffect(() => {
    listenForInstallPrompt()
  }, [])

  useEffect(() => {
    if (!isOpen) return
    const found = detectDevice()
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the device when it opens
    setDevice(found)
    setOs(found.os)
    setBrowser(
      browsersFor(found.os).includes(found.browser) ? found.browser : browsersFor(found.os)[0],
    )
    setInstalled(false)
    setCopied(false)
  }, [isOpen])

  if (!isOpen || !device) return null
  const phone = os === 'ios' || os === 'android'
  const isDetected = os === device.os && browser === device.browser
  const guide = installGuide(os, browser)
  const pickOs = (next: InstallOs) => {
    setOs(next)
    const list = browsersFor(next)
    setBrowser(next === device.os && list.includes(device.browser) ? device.browser : list[0])
  }
  const computerOs: InstallOs = device.mobile || device.os === 'other' ? 'windows' : device.os
  const link = typeof window === 'undefined' ? '' : `${window.location.origin}/`

  async function install() {
    const accepted = await promptInstall()
    if (accepted) {
      setInstalled(true)
      if (!debug) rememberAppInstalled()
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  function close(done: boolean) {
    if (done && !debug) rememberAppInstalled()
    if (!done && !debug) rememberInstallDismissed()
    onClose(done)
  }

  return (
    <QuickModal
      isOpen
      onOpenChange={(open) => !open && close(false)}
      title={
        device.standalone && !debug ? 'Você já está no app' : 'Tenha o Luminix na tela inicial'
      }
      subtitle={
        device.standalone && !debug
          ? 'Você abriu o Luminix pela tela inicial. Os avisos de novos agendamentos chegam como num app.'
          : 'Abre em um toque, em tela cheia, e recebe os avisos de agendamentos como qualquer app. Não ocupa espaço nem passa pela loja.'
      }
      badge={
        <>
          <Download size={13} aria-hidden /> App
        </>
      }
      footer={
        <>
          <Button variant="secondary" onPress={() => close(false)}>
            Agora não
          </Button>
          <Button variant="primary" onPress={() => close(true)}>
            <Check size={16} aria-hidden /> Pronto, já adicionei
          </Button>
        </>
      }
    >
      <div className="ia">
        {device.inApp ? (
          <p className="ia-alert" role="note">
            <TriangleAlert size={16} aria-hidden />
            Você abriu pelo navegador do {device.inApp}, que não instala apps. Toque em ··· e
            escolha “Abrir no navegador” (Safari ou Chrome) para continuar.
          </p>
        ) : null}

        <div className="ia-switch" role="radiogroup" aria-label="Onde instalar">
          <button
            type="button"
            role="radio"
            aria-checked={phone}
            onClick={() => pickOs(device.mobile ? device.os : 'android')}
          >
            <Smartphone size={16} aria-hidden /> Celular
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={!phone}
            onClick={() => pickOs(computerOs)}
          >
            <Laptop size={16} aria-hidden /> Computador
          </button>
        </div>

        {phone ? (
          <div className="ia-chips" role="radiogroup" aria-label="Sistema do celular">
            {(['ios', 'android'] as const).map((item) => (
              <button
                key={item}
                type="button"
                role="radio"
                aria-checked={os === item}
                onClick={() => pickOs(item)}
              >
                {osLabel[item]}
                {device.os === item ? <small>este</small> : null}
              </button>
            ))}
          </div>
        ) : null}

        <div className="ia-chips" role="radiogroup" aria-label="Navegador">
          {browsersFor(os).map((item) => (
            <button
              key={item}
              type="button"
              role="radio"
              aria-checked={browser === item}
              onClick={() => setBrowser(item)}
            >
              {browserLabel[item]}
              {device.os === os && device.browser === item ? <small>este</small> : null}
            </button>
          ))}
        </div>

        {installed ? (
          <p className="ia-done">
            <Check size={18} aria-hidden /> Instalado! Procure o ícone do Luminix na tela inicial.
          </p>
        ) : canPrompt && isDetected && guide.supported ? (
          <div className="ia-direct">
            <p>Seu navegador instala direto, sem passar pelo menu:</p>
            <Button variant="primary" onPress={() => void install()}>
              <Download size={16} aria-hidden /> Instalar agora
            </Button>
            <small>Se preferir pelo menu:</small>
          </div>
        ) : null}

        <ol className={guide.supported ? 'ia-steps' : 'ia-steps is-off'}>
          {guide.steps.map((step, index) => (
            <li key={step}>
              <span aria-hidden>{index + 1}</span>
              {step}
            </li>
          ))}
        </ol>
        {guide.note ? <p className="ia-note">{guide.note}</p> : null}

        {!device.mobile ? (
          <div className="ia-link">
            <p>
              <strong>No celular é melhor:</strong> abra este endereço no navegador do celular e
              siga os passos de lá.
            </p>
            <div>
              <code>{link}</code>
              <Button size="sm" variant="secondary" onPress={() => void copy()}>
                {copied ? <Check size={15} aria-hidden /> : <Copy size={15} aria-hidden />}
                {copied ? 'Copiado' : 'Copiar'}
              </Button>
            </div>
          </div>
        ) : null}

        {debug ? (
          <dl className="ia-debug" aria-label="Detecção">
            <dt>Sistema</dt>
            <dd>{osLabel[device.os]}</dd>
            <dt>Navegador</dt>
            <dd>{browserLabel[device.browser]}</dd>
            <dt>Celular</dt>
            <dd>{device.mobile ? 'sim' : 'não'}</dd>
            <dt>Já instalado</dt>
            <dd>{device.standalone ? 'sim (tela inicial)' : 'não'}</dd>
            <dt>Instalar direto</dt>
            <dd>{canPrompt ? 'disponível' : 'não oferecido pelo navegador'}</dd>
            <dt>Navegador de app</dt>
            <dd>{device.inApp ?? 'não'}</dd>
            <dt>User agent</dt>
            <dd className="ia-ua">{navigator.userAgent}</dd>
          </dl>
        ) : null}
      </div>
    </QuickModal>
  )
}
