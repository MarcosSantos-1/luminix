import type { ReactNode } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { StatusArt, type StatusKind } from './status-art'
import './status.css'

/** Texto padrão de cada estado. Cada tela pode trocar título, texto e ações. */
export const statusCopy: Record<StatusKind, { code: string; title: string; text: string }> = {
  'not-found': {
    code: 'Erro 404',
    title: 'Esta página saiu para um intervalo.',
    text: 'O endereço pode ter mudado ou não existir mais. Confira o link ou volte para o início.',
  },
  forbidden: {
    code: 'Acesso restrito',
    title: 'Esta área não está liberada para você.',
    text: 'Seu acesso não inclui esta parte. Se precisar dela, peça para quem administra o espaço liberar.',
  },
  unauthorized: {
    code: 'Entrar',
    title: 'Entre para continuar.',
    text: 'Esta página é só para quem está conectado. Faça login e você volta para cá.',
  },
  error: {
    code: 'Algo deu errado',
    title: 'Opa, algo esquentou por aqui.',
    text: 'Tivemos um problema ao abrir esta tela. Nada foi perdido: tente de novo em instantes.',
  },
  offline: {
    code: 'Sem conexão',
    title: 'Parece que a internet caiu.',
    text: 'Verifique o Wi-Fi ou os dados móveis. Assim que a conexão voltar, é só tentar de novo.',
  },
}

export type StatusAction =
  | { label: string; href: string; variant?: 'primary' | 'ghost'; icon?: ReactNode }
  | { label: string; onClick: () => void; variant?: 'primary' | 'ghost'; icon?: ReactNode }

/**
 * Tela cheia de estado: 404, sem acesso, entrar, erro e sem conexão.
 * Mesmo visual das telas de estado do site (apps/web/components/status).
 */
export function StatusPage({
  kind,
  title,
  text,
  code,
  actions,
  footnote,
  tone = 'light',
  extra,
}: {
  kind: StatusKind
  title?: string
  text?: ReactNode
  code?: string
  actions?: StatusAction[]
  /** Detalhe pequeno abaixo dos botões (ex.: código do erro para o suporte). */
  footnote?: ReactNode
  tone?: 'light' | 'dark'
  /** Botões já prontos de quem chama (ex.: AppStatus), exibidos com o mesmo estilo. */
  extra?: ReactNode
}) {
  const copy = statusCopy[kind]
  const list = actions ?? (extra ? [] : [{ label: 'Voltar ao início', href: '/' }])
  return (
    <main className="status-page" data-kind={kind} data-tone={tone}>
      <div className="status-card">
        <Link className="status-brand" href="/" aria-label="Luminix — início">
          <Image
            src={
              tone === 'dark' ? '/brand/logo-letter-white.webp' : '/brand/logo-letter-default.webp'
            }
            width={2170}
            height={725}
            alt="Luminix"
            priority
          />
        </Link>
        <StatusArt kind={kind} />
        <p className="status-code">{code ?? copy.code}</p>
        <h1>{title ?? copy.title}</h1>
        <p className="status-text">{text ?? copy.text}</p>
        <div className="status-actions">
          {list.map((action, index) => {
            const variant = action.variant ?? (index === 0 ? 'primary' : 'ghost')
            const content = (
              <>
                {action.icon}
                {action.label}
              </>
            )
            return 'href' in action ? (
              <Link
                key={action.label}
                className="status-btn"
                data-variant={variant}
                href={action.href}
              >
                {content}
              </Link>
            ) : (
              <button
                key={action.label}
                type="button"
                className="status-btn"
                data-variant={variant}
                onClick={action.onClick}
              >
                {content}
              </button>
            )
          })}
          {extra}
        </div>
        {footnote ? <p className="status-footnote">{footnote}</p> : null}
      </div>
    </main>
  )
}
