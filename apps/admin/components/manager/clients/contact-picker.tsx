'use client'

import { BookUser, PencilLine } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { SearchInput } from '@/components/ui/fields'
import { inviteFirstName } from '@/lib/contacts-import'
import type { ClinicApi } from '../settings/clinic-api'
import { contactPhone } from './contacts-import'
import './contacts.css'

type ListedContact = { name: string; phone: string; is_client: boolean }

/** What the client reads in the invite, so a private note in the name never surprises anyone. */
export function inviteNameHint(name: string) {
  const first = inviteFirstName(name)
  return first ? `No convite ela lê só o primeiro nome: “Oi, ${first}!”` : undefined
}

/**
 * Wraps the name and phone fields: with an imported list, she picks from it or fills by hand.
 * Without one (or without permission to see it), only the fields show.
 */
export function ContactPicker({
  api,
  onPick,
  onListing,
  children,
}: {
  api: ClinicApi
  /** `phone` ready for the field; `e164` is what gets saved while it stays unchanged. */
  onPick: (contact: { name: string; phone: string; e164: string }) => void
  onListing?: (listing: boolean) => void
  children: ReactNode
}) {
  const [listing, setListing] = useState(false)
  const [query, setQuery] = useState('')
  const [total, setTotal] = useState(0)
  const [contacts, setContacts] = useState<ListedContact[] | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!api.ready) return
    let active = true
    const timeout = window.setTimeout(
      () => {
        api
          .get<{ total: number; contacts: ListedContact[] }>(
            'contacts',
            query.trim() ? { q: query.trim() } : {},
          )
          .then((body) => {
            if (!active) return
            setTotal(body.total ?? 0)
            setContacts(body.contacts ?? [])
            setFailed(false)
          })
          .catch(() => active && setFailed(true))
      },
      query ? 220 : 0,
    )
    return () => {
      active = false
      window.clearTimeout(timeout)
    }
  }, [api, query])

  function show(next: boolean) {
    setListing(next)
    onListing?.(next)
  }

  if (!total) return children
  return (
    <div className="cpick">
      <div className="cimp-devices is-two" role="tablist" aria-label="Como preencher">
        <button type="button" role="tab" aria-selected={!listing} onClick={() => show(false)}>
          <PencilLine size={18} aria-hidden /> Preencher
        </button>
        <button type="button" role="tab" aria-selected={listing} onClick={() => show(true)}>
          <BookUser size={18} aria-hidden /> Escolher da lista
        </button>
      </div>
      {listing ? (
        <>
          <SearchInput
            className="lx-search-bar"
            ariaLabel="Buscar nos contatos importados"
            placeholder={`Buscar em ${total.toLocaleString('pt-BR')} ${total === 1 ? 'contato' : 'contatos'}`}
            value={query}
            onChange={setQuery}
          />
          {failed ? (
            <p className="cimp-note" role="alert">
              Não foi possível abrir a lista agora. Você pode preencher à mão.
            </p>
          ) : contacts?.length ? (
            <ul className="cpick-list lx-scroll">
              {contacts.map((contact) => (
                <li key={contact.phone}>
                  <button
                    type="button"
                    onClick={() => {
                      onPick({
                        name: contact.name,
                        phone: contactPhone(contact.phone),
                        e164: contact.phone,
                      })
                      show(false)
                    }}
                  >
                    <span>
                      <strong>{contact.name}</strong>
                      <small>{contactPhone(contact.phone)}</small>
                    </span>
                    {contact.is_client ? <i>Já é cliente</i> : null}
                  </button>
                </li>
              ))}
              {contacts.length >= 60 ? (
                <li className="cimp-note">Digite o nome ou o número para achar os outros.</li>
              ) : null}
            </ul>
          ) : (
            <p className="cimp-note">Nenhum contato com “{query.trim()}”.</p>
          )}
        </>
      ) : (
        children
      )}
    </div>
  )
}
