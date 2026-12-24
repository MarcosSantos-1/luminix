import Link from 'next/link'
import { Brand } from '../brand'
import { adminUrl } from '../../lib/admin-url'

export function SiteFooter() {
  return (
    <footer className="marketing-footer">
      <div className="footer-top">
        <div className="footer-brand">
          <Link href="/" aria-label="Luminix — início">
            <Brand preload={false} />
          </Link>
          <p>
            Mais espaço para cuidar.
            <br />
            Mais leveza para gerir.
          </p>
        </div>
        <nav aria-label="Para profissionais">
          <h2>Para seu espaço</h2>
          <a href={adminUrl('/cadastro')}>Criar minha conta</a>
          <a href={adminUrl('/login')}>Entrar na gestão</a>
          <Link href="/#como-comecar">Como começar</Link>
        </nav>
        <nav aria-label="Para clientes">
          <h2>Para você, cliente</h2>
          <Link href="/acesso">Orientações de acesso</Link>
          <Link href="/c/demonstracao">Conhecer a demonstração</Link>
          <Link href="/#duvidas">Dúvidas frequentes</Link>
        </nav>
        <nav aria-label="Informações legais">
          <h2>Transparência</h2>
          <Link href="/termos">Termos de uso</Link>
          <Link href="/privacidade">Política de privacidade</Link>
          <Link href="/cookies">Política de cookies</Link>
        </nav>
      </div>
      <div className="footer-bottom">
        <span>© {new Date().getFullYear()} Luminix</span>
        <span>
          KOMMITE DESENVOLVIMENTO DE SOFTWARE NAO CUSTOMIZAVEL LTDA · CNPJ 70.483.681/0001-71 · Rua
          Pais Leme, 215, conj. 1713, Pinheiros, São Paulo/SP, 05424-150
        </span>
        <span>Feito com cuidado para quem cuida.</span>
        <a href="#topo">Voltar ao topo ↑</a>
      </div>
    </footer>
  )
}
