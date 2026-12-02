'use client'

import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { WhatsAppLogo } from './whatsapp-logo'
import { SUPPORT_WHATSAPP_URL } from '../../lib/site'

/** Blocos que já têm os próprios botões: o atendimento some para não cobrir nada. */
const HIDE_OVER = '.lp-final, .ad-final, .lp-footer, .ad-foot'
/** Depois de um tempo aberto, o cartão vira só o ícone e para de ocupar espaço na leitura. */
const AUTO_COLLAPSE_MS = 9000

/**
 * Atendimento flutuante. Com `afterId`, só aparece quando esse elemento (o hero) sai da
 * tela. No celular é um ícone; no desktop, um cartão que se recolhe sozinho em alguns segundos.
 */
export function SupportFab({ afterId }: { afterId?: string }) {
  const [pastHero, setPastHero] = useState(!afterId)
  const [covering, setCovering] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const visible = pastHero && !covering

  useEffect(() => {
    if (!afterId) return
    const sentinel = document.getElementById(afterId)
    if (!sentinel) return
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry) return
      setPastHero(!entry.isIntersecting)
    })
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [afterId])

  useEffect(() => {
    const blocks = document.querySelectorAll(HIDE_OVER)
    if (!blocks.length) return
    const showing = new Set<Element>()
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) showing.add(entry.target)
          else showing.delete(entry.target)
        }
        setCovering(showing.size > 0)
      },
      { rootMargin: '0px 0px -40px 0px' },
    )
    blocks.forEach((block) => observer.observe(block))
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!visible || collapsed) return
    const timer = window.setTimeout(() => setCollapsed(true), AUTO_COLLAPSE_MS)
    return () => window.clearTimeout(timer)
  }, [visible, collapsed])

  return (
    <aside
      className="lp-fab"
      data-visible={visible}
      data-collapsed={collapsed}
      aria-label="Atendimento"
      inert={!visible}
    >
      <div className="lp-fab-card">
        <button
          type="button"
          className="lp-fab-dismiss"
          aria-label="Recolher atendimento"
          onClick={() => setCollapsed(true)}
        >
          <X size={14} aria-hidden />
        </button>
        <strong>Ficou com dúvida?</strong>
        <p>Fale com uma pessoa do time Luminix.</p>
        <a href={SUPPORT_WHATSAPP_URL} target="_blank" rel="noopener noreferrer">
          <WhatsAppLogo size={17} /> Chamar no WhatsApp
        </a>
      </div>
      <a
        className="lp-fab-icon"
        href={SUPPORT_WHATSAPP_URL}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Falar com atendente no WhatsApp"
      >
        <WhatsAppLogo size={26} />
      </a>
    </aside>
  )
}
