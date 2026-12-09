'use client'

import { Button } from '@heroui/react'
import {
  CalendarCheck,
  Check,
  History,
  Palmtree,
  Settings2,
  Sparkles,
  UsersRound,
  Wallet,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { MoneyField, SelectField, TextInputField } from '@/components/ui/fields'
import { QuickModal } from '../quick-modal'
import { ClinicApiError, type ClinicApi } from '../settings/clinic-api'
import { SettingsCard, StatusPill } from '../settings/settings-kit'
import { dateBr, initials, money, moneyInput, parseMoney, shortDateBr, timeBr } from './format'

export type PaySettings = {
  salaryCents: number | null
  benefitsCents: number | null
  payDay: number | null
  contract: string | null
  note: string
}

export type TeamPayee = {
  id: string
  name: string
  professional: boolean
  baseCents: number
  commissionBps: number
  attends: boolean
  /** The space's owner: never paid through the payroll. */
  owner?: boolean
  kind?: string
  role?: string
  photoUrl?: string | null
  settings?: PaySettings | null
  month?: { done: number; upcoming: number; missed: number; producedCents: number } | null
  away?: { days: number; kind: string; now: boolean } | null
  paid: { salaryCents: number; commissionCents: number; commissionBps: number; date: string } | null
}

const contracts: Record<string, string> = {
  clt: 'CLT',
  pj: 'PJ',
  freelancer: 'Freelancer',
  partner: 'Parceria',
  other: 'Outro vínculo',
}
const roleLabels: Record<string, string> = {
  owner: 'Proprietária(o)',
  manager: 'Gestão',
  admin: 'Administração',
  reception: 'Recepção',
  team: '',
  professional: '',
}
const roleLabel = (role?: string) => (role ? (roleLabels[role.trim().toLowerCase()] ?? role) : '')

const awayLabels: Record<string, string> = {
  vacation: 'Férias',
  collective_vacation: 'Férias coletivas',
  sick_leave: 'Licença',
  bereavement: 'Luto',
  training: 'Curso',
  event: 'Evento',
  other: 'Ausência',
}

/** What the month costs for this person (fixed part + benefits + commission on receipts). */
export function expectedPay(person: TeamPayee) {
  const fixed = (person.settings?.salaryCents ?? 0) + (person.settings?.benefitsCents ?? 0)
  const commission = Math.round((person.baseCents * person.commissionBps) / 10000)
  return { fixed, commission, total: fixed + commission }
}

const percent = (bps: number) => (bps / 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })

function Avatar({ person }: { person: TeamPayee }) {
  return person.photoUrl ? (
    // eslint-disable-next-line @next/next/no-img-element -- public media URL or data URL
    <img className="tp-avatar" src={person.photoUrl} alt="" />
  ) : (
    <span className="tp-avatar is-initials" aria-hidden>
      {initials(person.name)}
    </span>
  )
}

export function TeamPaySection({
  api,
  team,
  month,
  monthName,
  onPay,
  onChanged,
}: {
  api: ClinicApi
  team: TeamPayee[]
  month: string
  monthName: string
  onPay: (person: TeamPayee) => void
  onChanged: (text: string) => void
}) {
  const [editing, setEditing] = useState<TeamPayee | null>(null)
  const [history, setHistory] = useState<TeamPayee | null>(null)
  // A space run by one person has no payroll to show.

  // The owner's access and the owner's professional profile can be two records with one name:
  // show the professional (it has the appointments) in the managers column.
  const managerNames = new Set(
    team
      .filter((person) => !person.professional && person.kind === 'manager')
      .map((person) => person.name.trim().toLowerCase()),
  )
  const ownerNames = new Set(
    team.filter((person) => person.owner).map((person) => person.name.trim().toLowerCase()),
  )
  const merged = team
    .filter(
      (person) =>
        person.professional ||
        !team.some(
          (other) =>
            other.professional &&
            other.name.trim().toLowerCase() === person.name.trim().toLowerCase(),
        ),
    )
    .map((person) => ({
      ...person,
      owner: person.owner || ownerNames.has(person.name.trim().toLowerCase()),
      kind:
        person.professional && managerNames.has(person.name.trim().toLowerCase())
          ? 'manager'
          : person.kind,
    }))
  if (merged.length < 2) return null
  // The owner only has a card when she attends clients (to follow what she produced).
  const visible = merged.filter(
    (person) => !person.owner || person.attends || Boolean(person.month?.done),
  )
  if (!visible.length) return null
  const managers = visible.filter((person) => person.kind === 'manager')
  const staff = visible.filter((person) => person.kind !== 'manager')
  const totals = visible.reduce(
    (sum, person) => {
      // The owner's work counts as production, but never as payroll.
      if (person.owner && !person.paid)
        return { ...sum, produced: sum.produced + (person.month?.producedCents ?? 0) }
      const pay = expectedPay(person)
      const paid = person.paid ? person.paid.salaryCents + person.paid.commissionCents : 0
      return {
        expected: sum.expected + (person.paid ? paid : pay.total),
        paid: sum.paid + paid,
        commission: sum.commission + (person.paid ? person.paid.commissionCents : pay.commission),
        produced: sum.produced + (person.month?.producedCents ?? 0),
      }
    },
    { expected: 0, paid: 0, commission: 0, produced: 0 },
  )

  const card = (person: TeamPayee) => (
    <TeamCard
      key={person.id}
      person={person}
      monthName={monthName}
      onPay={() => onPay(person)}
      onEdit={() => setEditing(person)}
      onHistory={() => setHistory(person)}
    />
  )

  return (
    <SettingsCard
      icon={<UsersRound size={20} />}
      title="Salários e comissões"
      description="Quanto cada pessoa custa e produz no mês. A comissão usa o que entrou de atendimentos concluídos."
      help={{
        title: 'Como funciona?',
        text: 'Em cada card você define comissão, salário fixo e benefícios (tudo opcional). O valor a pagar já soma a comissão sobre os recebimentos do mês. Férias e licenças vêm da agenda (Fechamentos).',
      }}
    >
      <div className="fin-bills-sum tp-sum">
        <span>
          <small>Folha prevista</small>
          <strong>{money(totals.expected)}</strong>
        </span>
        <span>
          <small>Já pago</small>
          <strong>{money(totals.paid)}</strong>
        </span>
        <span>
          <small>Comissões</small>
          <strong>{money(totals.commission)}</strong>
        </span>
        <span>
          <small>Produção da equipe</small>
          <strong>{money(totals.produced)}</strong>
        </span>
      </div>
      <div className={managers.length ? 'tp-layout has-managers' : 'tp-layout'}>
        {managers.length ? (
          <section className="tp-group is-managers" aria-label="Gestão">
            <h4>Gestão</h4>
            <ul className="tp-cards">{managers.map(card)}</ul>
          </section>
        ) : null}
        <section className="tp-group" aria-label="Equipe">
          {managers.length ? <h4>Equipe</h4> : null}
          {staff.length ? (
            <ul className="tp-cards">{staff.map(card)}</ul>
          ) : (
            <p className="settings-muted">Só gestão cadastrada por enquanto.</p>
          )}
        </section>
      </div>
      {editing ? (
        <PaySettingsDialog
          key={editing.id}
          api={api}
          person={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            onChanged('Remuneração atualizada.')
          }}
        />
      ) : null}
      {history ? (
        <HistoryDialog
          key={history.id}
          api={api}
          person={history}
          month={month}
          monthName={monthName}
          onClose={() => setHistory(null)}
        />
      ) : null}
    </SettingsCard>
  )
}

function TeamCard({
  person,
  monthName,
  onPay,
  onEdit,
  onHistory,
}: {
  person: TeamPayee
  monthName: string
  onPay: () => void
  onEdit: () => void
  onHistory: () => void
}) {
  const pay = expectedPay(person)
  const commissioned = person.professional && person.commissionBps > 0
  const stats = person.month
  const contract = person.settings?.contract ? contracts[person.settings.contract] : null
  const away = person.away
  const tone = person.paid ? 'is-on' : away?.now ? 'is-away' : ''
  return (
    <li className={`tp-card ${tone}`}>
      <div className="tp-head">
        <Avatar person={person} />
        <div className="tp-who">
          <strong title={person.name}>{person.name}</strong>
          <small>
            {[roleLabel(person.role), contract].filter(Boolean).join(' · ') ||
              (person.attends ? 'Atende clientes' : 'Equipe')}
          </small>
        </div>
        <button
          type="button"
          className="fin-bill-edit"
          aria-label={`Configurar remuneração de ${person.name}`}
          onClick={onEdit}
        >
          <Settings2 size={14} />
        </button>
      </div>

      {/* Same four facts on every card ("—" when unused), so all cards line up. */}
      <dl className="tp-facts">
        <div>
          <dt>{commissioned ? `Comissão ${percent(person.commissionBps)}%` : 'Comissão'}</dt>
          <dd>{commissioned ? money(pay.commission) : '—'}</dd>
        </div>
        <div>
          <dt>Salário</dt>
          <dd>{person.settings?.salaryCents != null ? money(person.settings.salaryCents) : '—'}</dd>
        </div>
        <div>
          <dt>Benefícios</dt>
          <dd>{person.settings?.benefitsCents ? money(person.settings.benefitsCents) : '—'}</dd>
        </div>
        <div>
          <dt>Movimentou</dt>
          <dd>{person.attends || stats?.done ? money(stats?.producedCents ?? 0) : '—'}</dd>
        </div>
      </dl>
      <span
        className="tp-meta tp-line"
        title={
          person.attends || stats?.done
            ? `${stats?.done ?? 0} concluídos${stats?.upcoming ? ` · ${stats.upcoming} agendados` : ''}${stats?.missed ? ` · ${stats.missed} faltas/cancel.` : ''}`
            : undefined
        }
      >
        {away ? (
          <span
            className="tp-away"
            title={`${away.days} ${away.days === 1 ? 'dia' : 'dias'} de ausência em ${monthName}`}
          >
            <Palmtree size={12} aria-hidden />
            {awayLabels[away.kind] ?? 'Ausência'}
            {away.now ? ' agora' : ''} · {away.days}d
          </span>
        ) : null}
        {person.attends || stats?.done ? (
          <>
            <CalendarCheck size={13} aria-hidden /> {stats?.done ?? 0} concluídos
            {stats?.upcoming ? ` · ${stats.upcoming} agend.` : ''}
            {stats?.missed ? ` · ${stats.missed} faltas` : ''}
          </>
        ) : away ? null : (
          'Não atende clientes'
        )}
      </span>
      <span className="tp-line">
        {person.owner ? null : !commissioned &&
          person.settings?.salaryCents == null &&
          !person.paid ? (
          <button type="button" className="tp-setup" onClick={onEdit}>
            <Sparkles size={13} aria-hidden /> Definir{' '}
            {person.attends ? 'comissão ou salário' : 'salário'}
          </button>
        ) : person.settings?.payDay && !person.paid ? (
          <small className="tp-meta">Paga todo dia {person.settings.payDay}</small>
        ) : commissioned ? (
          <small className="tp-meta">Base da comissão {money(person.baseCents)}</small>
        ) : null}
      </span>

      <div className="tp-actions">
        {person.paid ? (
          <span className="fin-bill-done">
            <Check size={14} aria-hidden /> Pago{' '}
            {money(person.paid.salaryCents + person.paid.commissionCents)} ·{' '}
            {dateBr(person.paid.date)}
          </span>
        ) : person.owner ? null : (
          <Button size="sm" className="fin-bill-pay" onPress={onPay}>
            <Wallet size={14} aria-hidden /> {pay.total ? `Pagar ${money(pay.total)}` : 'Pagar'}
          </Button>
        )}
        {person.professional && (person.attends || stats?.done) ? (
          <Button
            size="sm"
            variant="ghost"
            isIconOnly
            aria-label={`Atendimentos de ${person.name}`}
            onPress={onHistory}
          >
            <History size={15} />
          </Button>
        ) : null}
      </div>
    </li>
  )
}

function PaySettingsDialog({
  api,
  person,
  onClose,
  onSaved,
}: {
  api: ClinicApi
  person: TeamPayee
  onClose: () => void
  onSaved: () => void
}) {
  const current = person.settings
  const [commission, setCommission] = useState(
    person.commissionBps ? percent(person.commissionBps) : '',
  )
  const [salary, setSalary] = useState(
    current?.salaryCents != null ? moneyInput(current.salaryCents) : '',
  )
  const [benefits, setBenefits] = useState(
    current?.benefitsCents != null ? moneyInput(current.benefitsCents) : '',
  )
  const [payDay, setPayDay] = useState(current?.payDay ? String(current.payDay) : 'none')
  const [contract, setContract] = useState(current?.contract ?? 'none')
  const [note, setNote] = useState(current?.note ?? '')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const rate = commission.trim() ? Number(commission.replace(',', '.')) : 0
  const validRate = Number.isFinite(rate) && rate >= 0 && rate <= 100
  const preview = Math.round((person.baseCents * Math.round(rate * 100)) / 10000)

  async function save() {
    if (!validRate || saving) return
    setSaving(true)
    setError('')
    try {
      await api.put(`finance/team/${person.id}/settings`, {
        professional: person.professional,
        ...(person.professional ? { commissionBps: Math.round(rate * 100) } : {}),
        salaryCents: salary.trim() ? (parseMoney(salary) ?? 0) : null,
        benefitsCents: benefits.trim() ? (parseMoney(benefits) ?? 0) : null,
        payDay: payDay === 'none' ? null : Number(payDay),
        contract: contract === 'none' ? null : contract,
        note: note.trim(),
      })
      onSaved()
    } catch (caught) {
      setError(
        caught instanceof ClinicApiError && caught.body?.error
          ? caught.body.error
          : 'Não foi possível salvar. Tente novamente.',
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <QuickModal
      isOpen
      onOpenChange={(open) => !open && !saving && onClose()}
      title={`Remuneração · ${person.name}`}
      subtitle="Tudo é opcional: preencha só o que a sua casa usa."
      footer={
        <Button onPress={() => void save()} isDisabled={!validRate || saving}>
          {saving ? 'Salvando…' : 'Salvar'}
        </Button>
      }
    >
      <div className="manager-form-grid">
        <SelectField
          label="Vínculo"
          value={contract}
          onChange={setContract}
          options={[
            { id: 'none', label: 'Não informar' },
            ...Object.entries(contracts).map(([id, label]) => ({ id, label })),
          ]}
        />
        {person.professional ? (
          <TextInputField
            label="Comissão por atendimento"
            value={commission}
            onChange={(text) => setCommission(text.replace(/[^0-9,.]/g, '').slice(0, 6))}
            inputMode="decimal"
            placeholder="Sem comissão"
            suffix="%"
            error={validRate ? undefined : 'Use um valor entre 0 e 100.'}
            description={
              rate > 0 && validRate
                ? `${money(preview)} sobre ${money(person.baseCents)} recebidos neste mês.`
                : undefined
            }
          />
        ) : null}
        <MoneyField
          label="Salário fixo"
          value={salary}
          onChange={setSalary}
          placeholder="Sem salário fixo"
        />
        <MoneyField
          label="Benefícios (VT, VR, ajuda de custo)"
          value={benefits}
          onChange={setBenefits}
          placeholder="Nenhum"
        />
        <SelectField
          label="Dia do pagamento"
          value={payDay}
          onChange={setPayDay}
          options={[
            { id: 'none', label: 'Sem dia certo' },
            ...Array.from({ length: 31 }, (_, index) => ({
              id: String(index + 1),
              label: `Todo dia ${index + 1}`,
            })),
          ]}
        />
        <TextInputField
          label="Observação"
          value={note}
          onChange={setNote}
          maxLength={240}
          placeholder="Ex.: comissão maior em pacotes"
        />
      </div>
      {error ? (
        <p className="apt-error" role="alert">
          {error}
        </p>
      ) : null}
    </QuickModal>
  )
}

type HistoryItem = {
  id: string
  startsAt: string
  status: string
  priceCents: number
  paidCents: number
  fromPackage?: boolean
  client: string
  service: string
}
const statusLabels: Record<string, string> = {
  completed: 'Concluído',
  scheduled: 'Agendado',
  confirmed: 'Confirmado',
  canceled: 'Cancelado',
  no_show: 'Faltou',
  in_progress: 'Em atendimento',
}

function HistoryDialog({
  api,
  person,
  month,
  monthName,
  onClose,
}: {
  api: ClinicApi
  person: TeamPayee
  month: string
  monthName: string
  onClose: () => void
}) {
  const [items, setItems] = useState<HistoryItem[] | null>(null)
  const [error, setError] = useState('')
  const loaded = useRef(false)
  useEffect(() => {
    if (loaded.current || !api.ready) return
    loaded.current = true
    api
      .get<{ appointments: HistoryItem[] }>(`finance/team/${person.id}/appointments`, { month })
      .then((body) => setItems(body.appointments))
      .catch(() => setError('Não foi possível carregar os atendimentos.'))
  }, [api, person.id, month])

  const done = (items ?? []).filter((item) => item.status === 'completed')
  const produced = done.reduce((sum, item) => sum + item.priceCents, 0)
  const received = done.reduce((sum, item) => sum + item.paidCents, 0)

  return (
    <QuickModal
      isOpen
      size="lg"
      onOpenChange={(open) => !open && onClose()}
      title={`Atendimentos · ${person.name}`}
      subtitle={`Em ${monthName}`}
    >
      <div className="fin-bills-sum tp-sum">
        <span>
          <small>Concluídos</small>
          <strong>{done.length}</strong>
        </span>
        <span>
          <small>Movimentou</small>
          <strong>{money(produced)}</strong>
        </span>
        <span>
          <small>Recebido</small>
          <strong>{money(received)}</strong>
        </span>
        {person.commissionBps ? (
          <span>
            <small>Comissão {percent(person.commissionBps)}%</small>
            <strong>{money(Math.round((person.baseCents * person.commissionBps) / 10000))}</strong>
          </span>
        ) : null}
      </div>
      {error ? (
        <p className="apt-error" role="alert">
          {error}
        </p>
      ) : !items ? (
        <p className="settings-muted">Carregando…</p>
      ) : items.length ? (
        <ul className="biz-list tp-history">
          {items.map((item) => (
            <li key={item.id}>
              <div className="biz-row-main">
                <strong>{item.client}</strong>
                <span className="biz-row-meta">
                  {item.service}
                  {item.fromPackage ? ' (pacote)' : ''} · {shortDateBr(item.startsAt)} às{' '}
                  {timeBr(item.startsAt)}
                </span>
              </div>
              <div className="tp-history-end">
                <strong>{money(item.priceCents)}</strong>
                <StatusPill
                  tone={
                    item.status === 'completed'
                      ? item.paidCents >= item.priceCents
                        ? 'on'
                        : 'info'
                      : item.status === 'canceled' || item.status === 'no_show'
                        ? 'off'
                        : 'info'
                  }
                >
                  {item.status === 'completed' && item.priceCents > item.paidCents
                    ? 'A receber'
                    : (statusLabels[item.status] ?? item.status)}
                </StatusPill>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="settings-muted">Nenhum atendimento neste mês.</p>
      )}
    </QuickModal>
  )
}
