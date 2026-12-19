'use client'

import { resetCookieChoice, useCookieState } from '../../lib/cookie-consent'

const label = {
  all: 'Estatísticas permitidas',
  essential: 'Só cookies essenciais',
  none: 'Ainda sem escolha',
  pending: '',
} as const

/** Shows the current choice on /cookies and lets the person change it. */
export function CookieChoiceButton() {
  const state = useCookieState()
  return (
    <p className="cookie-choice">
      <strong>Sua escolha neste aparelho: </strong>
      {label[state]}
      {state === 'all' || state === 'essential' ? (
        <>
          {' '}
          <button type="button" onClick={resetCookieChoice}>
            Mudar minha escolha
          </button>
        </>
      ) : null}
    </p>
  )
}
