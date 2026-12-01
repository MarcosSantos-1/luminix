'use client'

import { useEffect, useState } from 'react'
import { StatusArt } from './status-art'
import './status.css'

type State = 'online' | 'offline' | 'back'

/**
 * Avisa quando a internet cai (e quando volta) sem tirar a pessoa da tela em que está.
 * Montado uma vez no layout raiz.
 */
export function ConnectionWatcher() {
  const [state, setState] = useState<State>('online')

  useEffect(() => {
    let timer: number | undefined
    const offline = () => {
      window.clearTimeout(timer)
      setState('offline')
    }
    const online = () => {
      setState((current) => (current === 'offline' ? 'back' : current))
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setState('online'), 3200)
    }
    if (!navigator.onLine) offline()
    window.addEventListener('offline', offline)
    window.addEventListener('online', online)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('offline', offline)
      window.removeEventListener('online', online)
    }
  }, [])

  if (state === 'online') return null
  if (state === 'back')
    return (
      <div className="connection-sheet" data-state="back" role="status">
        <span className="connection-dot" aria-hidden />
        <strong>Conexão de volta. Tudo certo por aqui.</strong>
      </div>
    )
  return (
    <div className="connection-sheet" role="alert">
      <StatusArt kind="offline" />
      <div>
        <strong>Você está sem internet</strong>
        <p>O que já está na tela continua aqui. Quando a conexão voltar, seguimos.</p>
        <button type="button" onClick={() => window.location.reload()}>
          Tentar de novo
        </button>
      </div>
    </div>
  )
}
