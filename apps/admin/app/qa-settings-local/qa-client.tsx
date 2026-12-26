'use client'

import { useMemo } from 'react'
import { ManagerHome } from '@/components/manager/manager-home'
import { ClinicSettings } from '@/components/manager/sections/clinic-settings'
import { MediaLibrary } from '@/components/manager/media/media-library'
import { HomeDashboard } from '@/components/manager/business/home-dashboard'
import { ClientsPanel } from '@/components/manager/sections/clients-panel'
import { AgendaPanel } from '@/components/manager/sections/agenda-panel'
import { ServicesPanel } from '@/components/manager/business/services-panel'
import { FinancePanel } from '@/components/manager/business/finance-panel'
import { ReportsPanel } from '@/components/manager/business/reports-panel'
import { InventoryPanel } from '@/components/manager/business/inventory-panel'
import { MarketingPanel } from '@/components/manager/business/marketing-panel'
import type { Brand } from '@/components/manager/business/marketing-brand'
import type { PlanPiece } from '@/components/manager/business/marketing-planner'
import type { Catalog } from '@/components/manager/business/catalog-model'
import { allowedSections } from '@/lib/access'

const qaPermissions = [
  'agenda:read',
  'agenda:manage',
  'client:read',
  'clinic:manage',
  'finance:manage',
  'inventory:manage',
  'settings:manage',
  'media:read',
]
import { ClinicApiProvider, type ClinicApi } from '@/components/manager/settings/clinic-api'
import { SiteEditor } from '@/components/site-editor/site-editor'
import { SiteEditorTour } from '@/components/site-editor/site-editor-tour'
import { SpaceThemeProvider } from '@/components/space-theme'
import '@/app/dashboard/manager.css'
import {
  demoAccess,
  demoAgenda,
  demoClients,
  demoBanners,
  demoCampaigns,
  demoCreatives,
  demoDashboard,
  demoInventory,
  demoProfile,
} from './demo-fixtures'

const web = 'http://localhost:3001'
const services = [
  ['a1b2c3d4-0000-4000-8000-000000000001', 'Corte feminino', 'Cabelo', 12000, 'instant'],
  ['a1b2c3d4-0000-4000-8000-000000000002', 'Coloração', 'Cabelo', 25000, 'instant'],
  ['a1b2c3d4-0000-4000-8000-000000000003', 'Limpeza de pele', 'Estética facial', 18000, 'instant'],
  [
    'a1b2c3d4-0000-4000-8000-000000000004',
    'Design de sobrancelhas',
    'Sobrancelhas',
    6000,
    'instant',
  ],
  [
    'a1b2c3d4-0000-4000-8000-000000000005',
    'Laser CO2',
    'Estética avançada',
    90000,
    'manual_release',
  ],
] as const
const fixtures: Record<string, unknown> = {
  profile: {
    clinic: {
      name: 'Studio Lumière',
      slug: 'studio-lumiere',
      status: 'active',
      shareCode: 'KW-4374',
    },
    region: { locale: 'pt-BR', timezone: 'America/Sao_Paulo', currency: 'BRL' },
    profile: {
      name: 'Studio Lumière',
      ownerName: 'Maria Aparecida',
      category: 'estetica-facial',
      email: 'maria@example.com',
      phone: '+5511987654321',
      whatsapp: '+5511987654321',
      foundedYear: '2012',
      instagram: '@studiolumiere',
      facebook: '',
      website: '',
      logoAssetId: '',
      logoUrl: null,
      taxId: '•••0001',
      taxIdKind: 'cnpj',
      addressLine: 'Rua Augusta',
      addressNumber: '1500',
      addressDistrict: 'Consolação',
      addressNote: '',
      city: 'São Paulo',
      state: 'SP',
      postalCode: '01304001',
    },
  },
  'booking-rules': {
    acceptInApp: false,
    rules: {
      bookingNoticeHours: 1,
      bookingWindowDays: 30,
      cancellationHours: 4,
      specialCancellationHours: 24,
      reschedulingHours: null,
      clientInstructions: '',
      lateChangeRetentionPercent: 0,
      noShowRetentionPercent: 0,
      depositScope: 'none',
      depositPercent: 20,
      depositThresholdCents: 30000,
    },
    services: services.map(([id, name, category, priceCents, bookingMode]) => ({
      id,
      name,
      category,
      description: '',
      priceCents,
      durationMinutes: 60,
      priceType: 'fixed',
      bookingMode,
      audience: 'all',
      sensitive: false,
      resourceName: '',
      cancellationHours: null,
      depositRequired: false,
      lateChangeRetentionPercent: null,
      noShowRetentionPercent: null,
    })),
  },
  publication: {
    publication: {
      slug: 'studio-lumiere',
      status: 'active',
      enabled: true,
      address: true,
      contacts: true,
    },
  },
  slug: { slug: 'studio-lumiere', previous: ['kw-4374'], suggestion: null },
  team: {
    selfMembershipId: 'm-owner',
    clinicHours: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
      weekday,
      enabled: weekday > 0,
      start: '08:00',
      end: weekday === 6 ? '14:00' : '19:00',
      breaks: [],
    })),
    services: services.map(([id, name, category]) => ({
      id,
      name,
      category,
      sensitive: false,
      audience: 'all',
    })),
    professionals: [
      {
        id: 'b1b2c3d4-0000-4000-8000-000000000001',
        name: 'Joana Lima',
        role: 'Cabeleireira',
        gender: 'female',
        audience: 'all',
        membershipId: 'm-joana',
        photoAssetId: '',
        photoUrl: null,
        serviceIds: [services[0][0], services[1][0]],
        serviceAudiences: {},
        days: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
          weekday,
          enabled: weekday >= 2 && weekday <= 6,
          start: '09:00',
          end: weekday === 6 ? '14:00' : '18:00',
          breaks: weekday === 6 ? [] : [{ start: '12:00', end: '13:00' }],
        })),
      },
    ],
  },
  'access-levels': {
    options: (
      [
        ['team', 'agenda:manage', true],
        ['team', 'client:manage', true],
        ['team', 'service:manage', true],
        ['team', 'inventory:manage', true],
        ['team', 'media:manage', true],
        ['team', 'schedule:manage', true],
        ['team', 'marketing:manage', false],
        ['team', 'vacation:manage', false],
      ] as const
    ).map(([role, permission, enabled]) => ({
      role,
      permission,
      enabled,
      enabledByDefault: enabled,
    })),
  },
  staff: {
    members: [
      {
        id: 'm-owner',
        name: 'Maria Aparecida',
        email: 'maria@example.com',
        role: 'owner',
        status: 'active',
        isSelf: true,
        professionalId: null,
        invitedAt: null,
        lastSignInAt: '2026-11-08T12:00:00.000Z',
      },
      {
        id: 'm-joana',
        name: 'Joana Lima',
        email: 'joana@example.com',
        role: 'team',
        status: 'active',
        isSelf: false,
        professionalId: 'b1b2c3d4-0000-4000-8000-000000000001',
        invitedAt: '2026-11-01T12:00:00.000Z',
        lastSignInAt: '2026-11-07T12:00:00.000Z',
      },
      {
        id: 'm-ana',
        name: 'Ana Recepção',
        email: 'ana@example.com',
        role: 'team',
        status: 'active',
        isSelf: false,
        professionalId: null,
        invitedAt: '2026-11-08T12:00:00.000Z',
        lastSignInAt: null,
      },
      {
        id: 'm-bia',
        name: 'Bia',
        email: 'bia@example.com',
        role: 'team',
        status: 'revoked',
        isSelf: false,
        professionalId: null,
        invitedAt: '2026-10-01T12:00:00.000Z',
        lastSignInAt: '2026-10-05T12:00:00.000Z',
      },
    ],
  },
  library: {
    storageReady: true,
    canManage: true,
    usage: { libraryBytes: 48_500_000, otherBytes: 1_200_000, items: 3, trashed: 0 },
    folders: [
      { id: 'f-inbox', name: 'Para organizar', systemKey: 'inbox', count: 0 },
      { id: 'f-clients', name: 'Clientes', systemKey: 'clients', count: 0 },
      {
        id: 'f-c-juliana',
        name: 'Juliana Lima',
        systemKey: null,
        count: 4,
        parentId: 'f-clients',
        clientId: 'c1',
      },
      {
        id: 'f-c-0',
        name: 'Maria Aparecida dos Santos Oliveira',
        systemKey: null,
        count: 1,
        parentId: 'f-clients',
        clientId: 'cx0',
        coverUrl: '/brand/machines/20.webp',
      },
      {
        id: 'f-c-1',
        name: 'Beatriz Alves',
        systemKey: null,
        count: 2,
        parentId: 'f-clients',
        clientId: 'cx1',
        coverUrl: '/brand/machines/21.webp',
      },
      {
        id: 'f-c-2',
        name: 'Renata Dias',
        systemKey: null,
        count: 3,
        parentId: 'f-clients',
        clientId: 'cx2',
        coverUrl: null,
      },
      {
        id: 'f-c-3',
        name: 'Paula Mendes',
        systemKey: null,
        count: 4,
        parentId: 'f-clients',
        clientId: 'cx3',
        coverUrl: null,
      },
      {
        id: 'f-c-4',
        name: 'Sofia Rocha',
        systemKey: null,
        count: 5,
        parentId: 'f-clients',
        clientId: 'cx4',
        coverUrl: null,
      },
      {
        id: 'f-c-camila',
        name: 'Camila Santos',
        systemKey: null,
        count: 2,
        parentId: 'f-clients',
        clientId: 'c2',
      },
      { id: 'f-ba', name: 'Antes e depois', systemKey: 'before_after', count: 0 },
      { id: 'f-mkt', name: 'Marketing', systemKey: 'marketing', count: 3 },
      { id: 'f-space', name: 'Espaço', systemKey: 'space', count: 0 },
      { id: 'f-team', name: 'Equipe', systemKey: 'team', count: 0 },
      { id: 'f-brides', name: 'Noivas 2026', systemKey: null, count: 0 },
    ],
  },
  'library/items?folder=f-mkt': {
    items: ['demo-hair', 'demo-studio', 'demo-portrait'].map((name, index) => ({
      id: `i-${index}`,
      folderId: 'f-mkt',
      title: ['Coloração cobre', 'Recepção nova', 'Ensaio de penteado'][index],
      createdAt: '2026-11-08T12:00:00.000Z',
      bytes: 420_000,
      thumbUrl: `${web}/clinic/${name}.webp`,
      fullUrl: `${web}/clinic/${name}.webp`,
    })),
  },
  dashboard: {
    today: '2026-11-09',
    upcomingWeek: 14,
    canManageAgenda: true,
    activePromotions: 1,
    clients: { newThisMonth: 4, total: 87 },
    finance: { monthIncomeCents: 482000, monthExpenseCents: 61000, todayExpectedCents: 61000 },
    lowStock: [{ name: 'Esmalte nude', quantity: 1, unit: 'fr' }],
    appointments: [
      ['09:00', 'Juliana Lima', 'Corte feminino', 'completed', 12000],
      ['10:30', 'Camila Santos', 'Coloração', 'confirmed', 20000],
      ['13:00', 'Beatriz Alves', 'Limpeza de pele', 'confirmed', 18000],
      ['15:30', 'Mariana Costa', 'Micropigmentação', 'confirmed', 0],
    ].map(([time, client, service, status, price], index) => ({
      id: `a1b2c3d4-0000-4000-8000-0000000001${index}0`,
      startsAt: `2026-11-09T${time}:00-03:00`,
      endsAt: `2026-11-09T${time}:00-03:00`,
      previousStartsAt: index === 2 ? '2026-11-06T14:00:00-03:00' : null,
      status,
      clientId: 'a1b2c3d4-0000-4000-8000-000000000101',
      client,
      phone: '+5511987654321',
      clientNotes: index === 1 ? 'Alergia a amônia. Gestante (2º trimestre).' : null,
      notes: null,
      warnings: [],
      service,
      professional: 'Joana Lima',
      priceCents: price,
      paid: index === 0,
      paidCents: index === 0 ? price : index === 1 ? 10000 : 0,
      bookingSource: index === 1 ? 'client' : 'manager',
      checkedInAt: index === 2 ? '2026-11-09T12:55:00-03:00' : null,
      // Mariana: "a combinar", booked by the team: the amount is set at check-in.
      priceType: index === 3 ? 'quote' : 'fixed',
      promotion: index === 1,
      // A package session sold "paga depois": price 0 on the visit, the debt in the package.
      ...(index === 2
        ? {
            service: 'Cobertura de Tatuagem',
            priceCents: 0,
            package: {
              id: 'a1b2c3d4-0000-4000-8000-000000000901',
              name: 'Cobertura de Tatuagem',
              kind: 'sessions',
              plan: 'later',
              session: 1,
              total: 4,
              priceCents: 80000,
              paidCents: 0,
              remainingCents: 80000,
              installmentCents: 20000,
              visitPaidCents: 0,
              dueNowCents: 80000,
            },
          }
        : {}),
    })),
    upcoming: [
      ['2026-11-10T09:00', 'Renata Dias', 'Coloração', 25000],
      ['2026-11-11T14:00', 'Paula Mendes', 'Limpeza de pele', 18000],
    ].map(([when, client, service, price], index) => ({
      id: `a1b2c3d4-0000-4000-8000-0000000002${index}0`,
      startsAt: `${when}:00-03:00`,
      endsAt: `${when}:00-03:00`,
      previousStartsAt: null,
      status: index ? 'scheduled' : 'confirmed',
      clientId: 'a1b2c3d4-0000-4000-8000-000000000101',
      client,
      phone: '+5511987654321',
      clientNotes: null,
      notes: null,
      warnings: [],
      service,
      professional: 'Joana Lima',
      priceCents: price,
      paid: false,
    })),
    activity: [
      {
        entity: 'appointments',
        action: 'INSERT',
        label: 'Camila Santos',
        detail: 'Coloração · 09/11 10:30',
        createdAt: new Date(Date.now() - 300000).toISOString(),
      },
      {
        entity: 'finance_entries',
        action: 'INSERT',
        label: 'Corte feminino · Juliana Lima',
        detail: '120,00',
        createdAt: new Date(Date.now() - 1800000).toISOString(),
      },
      {
        entity: 'clinic_clients',
        action: 'INSERT',
        label: 'Patrícia Gomes',
        detail: null,
        createdAt: new Date(Date.now() - 7200000).toISOString(),
      },
      {
        entity: 'inventory_movements',
        action: 'INSERT',
        label: 'Esmalte nude',
        detail: 'Saída · saldo 1',
        createdAt: new Date(Date.now() - 86400000).toISOString(),
      },
    ],
  },
  catalog: {
    today: '2026-11-09',
    canManage: true,
    deposit: { scope: 'selected', clinicPercent: 30, canCollect: true, online: false },
    team: [
      { id: 'a1b2c3d4-0000-4000-8000-000000000201', name: 'Joana Lima', photoUrl: null },
      { id: 'a1b2c3d4-0000-4000-8000-000000000202', name: 'Maria Aparecida', photoUrl: null },
    ],
    services: services.map(([id, name, category, priceCents, bookingMode], index) => ({
      id,
      name,
      category,
      description: '',
      priceCents,
      priceType: index === 4 ? 'from' : 'fixed',
      durationMinutes: 60,
      bookingMode,
      audience: 'all',
      sensitive: false,
      status: index === 3 ? 'archived' : 'active',
      professionals: index === 2 ? 0 : 1,
      bookings90d: 12 - index * 2,
      promotion:
        index === 1 ? { id: 'p1', percent: 20, endsOn: '2026-11-30', priceCents: 20000 } : null,
      deposit: {
        required: index === 0 || index === 1,
        mode: index === 1 ? 'fixed' : 'inherit',
        percent: null,
        cents: index === 1 ? 5000 : null,
        active: index === 0,
        shareCents: index === 1 ? 5000 : Math.round(priceCents * 0.3),
      },
    })),
    promotions: [
      {
        id: 'p1',
        name: 'Novembro colorido',
        kind: 'percent',
        percent: 20,
        prices: {},
        startsOn: '2026-11-01',
        endsOn: '2026-11-30',
        status: 'active',
        showOnSite: true,
        serviceIds: [services[1][0]],
      },
    ],
  },
  'finance?month=2026-11': {
    month: '2026-11',
    today: '2026-11-17',
    totals: {
      incomeCents: 482000,
      incomeAppointmentsCents: 431000,
      expenseCents: 356000,
      expenseFixedCents: 228000,
      balanceCents: 126000,
    },
    bills: [
      {
        id: 'b1',
        name: 'Aluguel',
        category: 'Aluguel',
        amountCents: 180000,
        dueDay: 10,
        entryId: 'e3',
        paidCents: 180000,
        paidOn: '2026-11-10',
      },
      {
        id: 'b2',
        name: 'Energia (luz)',
        category: 'Contas',
        amountCents: 42000,
        dueDay: 15,
        entryId: null,
        paidCents: null,
        paidOn: null,
      },
      {
        id: 'b3',
        name: 'Internet e telefone',
        category: 'Contas',
        amountCents: 15000,
        dueDay: 19,
        entryId: null,
        paidCents: null,
        paidOn: null,
      },
      {
        id: 'b4',
        name: 'Contador',
        category: 'Serviços',
        amountCents: 35000,
        dueDay: 28,
        entryId: null,
        paidCents: null,
        paidOn: null,
      },
    ],
    expenseCategories: [
      { category: 'Aluguel', cents: 180000, fixedCents: 180000 },
      { category: 'Produtos', cents: 61000, fixedCents: 0 },
      { category: 'Contas', cents: 48000, fixedCents: 48000 },
      { category: 'Equipe', cents: 45000, fixedCents: 0 },
      { category: 'Marketing', cents: 22000, fixedCents: 0 },
    ],
    trend: [
      ['2026-06', 351000, 298000],
      ['2026-07', 402000, 310000],
      ['2026-08', 388000, 342000],
      ['2026-09', 455000, 331000],
      ['2026-10', 512000, 367000],
      ['2026-11', 482000, 356000],
    ].map(([month, incomeCents, expenseCents]) => ({ month, incomeCents, expenseCents })),
    topClients: [
      { client: 'Marina Duarte', cents: 86000, visits: 3 },
      { client: 'Cecília Araújo', cents: 54000, visits: 2 },
      { client: 'Beatriz Lopes', cents: 32000, visits: 1 },
    ],
    courtesyAppointments: 4,
    stock: {
      items: 18,
      valueCents: 264000,
      restockCents: 38000,
      usedCents: 57500,
      low: 2,
      withoutCost: 3,
    },
    forecast: { cents: 380000, appointments: 21 },
    pending: [
      {
        appointmentId: 'x1',
        startsAt: '2026-11-09T12:00:00.000Z',
        priceCents: 12000,
        client: 'Juliana Lima',
        service: 'Corte feminino',
      },
      {
        appointmentId: 'x2',
        startsAt: '2026-11-12T15:00:00.000Z',
        priceCents: 0,
        quote: true,
        client: 'Camila Santos',
        service: 'Tatuagem personalizada',
      },
    ],
    entries: [
      {
        id: 'e1',
        kind: 'income',
        amountCents: 20000,
        occurredOn: '2026-11-08',
        description: 'Coloração · Ana Paula',
        category: 'Atendimentos',
        method: 'pix',
        appointmentId: 'y',
      },
      {
        id: 'e2',
        kind: 'expense',
        amountCents: 61000,
        occurredOn: '2026-11-05',
        description: 'Reposição de produtos',
        category: 'Produtos',
        method: 'debit',
        appointmentId: null,
      },
    ],
  },
  inventory: {
    lowStock: 1,
    stockValueCents: 154000,
    items: [
      {
        id: 'i1',
        name: 'Esmalte nude',
        category: 'Unhas',
        unit: 'fr',
        quantity: 1,
        minQuantity: 3,
        costCents: 1200,
      },
      {
        id: 'i2',
        name: 'Shampoo profissional',
        category: 'Cabelo',
        unit: 'ml',
        quantity: 2350,
        minQuantity: 1000,
        costCents: 4500,
        packageSize: 1000,
        packageLabel: 'frasco',
        alertPercent: 25,
        referenceQuantity: 4000,
        catalogId: 'shampoo',
        used30: 1650,
        services: 3,
        tracksExpiry: true,
        expiresOn: new Date(Date.now() + 12 * 86400000).toISOString().slice(0, 10),
        expiresIn: 12,
      },
      {
        id: 'i4',
        name: 'Solução para peeling',
        category: 'Estética facial',
        unit: 'ml',
        quantity: 80,
        minQuantity: 20,
        costCents: 9000,
        tracksExpiry: true,
        expiresOn: new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10),
        expiresIn: -3,
      },
      {
        id: 'i5',
        name: 'Toxina botulínica',
        category: 'Estética avançada',
        unit: 'un',
        quantity: 4,
        minQuantity: 1,
        costCents: 90000,
        tracksExpiry: true,
        expiresOn: null,
        expiresIn: null,
      },
      {
        id: 'i3',
        name: 'Luvas descartáveis',
        category: 'Descartáveis',
        unit: 'cx',
        quantity: 12,
        minQuantity: 4,
        costCents: 3200,
      },
    ],
    movements: [
      {
        id: 'm1',
        name: 'Esmalte nude',
        unit: 'fr',
        kind: 'out',
        quantity: 2,
        balance: 1,
        note: 'Uso nos atendimentos',
        createdAt: new Date().toISOString(),
      },
    ],
  },
  marketing: {
    today: '2026-11-09',
    site: { slug: 'studio-lumiere', published: true },
    birthdays: [{ id: 'c1', name: 'Fernanda Rocha', phone: '+5511987654321', day: 14 }],
    inactive: [
      {
        id: 'c2',
        name: 'Patrícia Gomes',
        phone: '+5511987654321',
        lastVisit: '2026-08-20T12:00:00.000Z',
      },
    ],
  },
  overview: {
    services: services.map(([, name, , price]) => ({
      name,
      price_cents: price,
      duration_minutes: 60,
    })),
    professionals: [
      { display_name: 'Maria Aparecida', photo_url: null },
      { display_name: 'Joana Lima', photo_url: null },
    ],
  },
  showcase: {
    showcase: {
      style: 'classic',
      subtitle: 'Beleza e cuidado feitos para você',
      featured: [],
      gallery: ['g1', 'g2'],
    },
    initialHero: 'cabelo',
    services: services.map(([id, name, category]) => ({ id, name, category })),
    photos: [
      { id: 'g1', url: `${web}/clinic/demo-hair.webp` },
      { id: 'g2', url: `${web}/clinic/demo-studio.webp` },
    ],
  },
  'showcase/preview': {
    publication: { enabled: true, address: true, contacts: true },
    clinic: {
      slug: 'studio-lumiere',
      code: 'KW-4374',
      name: 'Studio Lumière',
      theme: 'rosa',
      heroCategory: 'cabelo',
      style: 'classic',
      subtitle: null,
      hidden: [],
      foundedYear: 2012,
      logoUrl: null,
      whatsapp: '+5511987654321',
      instagram: '@studiolumiere',
      facebook: null,
      website: null,
      location: {
        line: 'Rua Augusta',
        number: '1500',
        district: 'Consolação',
        city: 'São Paulo',
        state: 'SP',
        postalCode: '01304001',
      },
      hours: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday,
        available: weekday > 0,
        periods: weekday > 0 ? [{ start: '09:00', end: '18:00' }] : [],
      })),
      services: services.map(([id, name, category, priceCents, bookingMode]) => ({
        id,
        name,
        category,
        description: null,
        priceCents,
        priceType: 'fixed',
        durationMinutes: 60,
        bookingMode,
      })),
      gallery: [],
      featured: [],
      servicePhotos: [],
    },
  },
}

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60000).toISOString()
const qaPeople = [
  { id: 'a1b2c3d4-0000-4000-8000-000000000201', name: 'Joana Lima' },
  { id: 'a1b2c3d4-0000-4000-8000-000000000202', name: 'Maria Aparecida' },
]

function qaClosures(at: (offset: number, time: string) => string) {
  return [
    {
      id: 'a1b2c3d4-0000-4000-8000-000000000901',
      professional_id: qaPeople[1].id,
      starts_on: at(7, '00:00').slice(0, 10),
      ends_on: at(11, '00:00').slice(0, 10),
      kind: 'vacation',
      note: null,
    },
  ]
}

/** Agenda of the current week: confirmed, pending, paid, canceled and rescheduled examples. */
const qaContacts: { name: string; phone: string; is_client: boolean }[] = []
const qaCreatedClients: { id: string; display_name: string; contact_phone: string | null }[] = []

function qaAgenda() {
  const monday = new Date()
  monday.setHours(0, 0, 0, 0)
  monday.setDate(monday.getDate() + (monday.getDay() === 0 ? -6 : 1 - monday.getDay()))
  const at = (offset: number, time: string) => {
    const day = new Date(monday)
    day.setDate(day.getDate() + offset)
    const date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`
    return `${date}T${time}:00-03:00`
  }
  const rows = [
    [0, '09:00', 'Juliana Lima', 'Corte feminino', 'completed', true, null],
    [0, '11:00', 'Camila Santos', 'Coloração', 'confirmed', false, null],
    [
      1,
      '14:00',
      'Beatriz Alves',
      'Limpeza de pele profunda com extração',
      'scheduled',
      false,
      null,
    ],
    [2, '10:00', 'Mariana Costa', 'Design de sobrancelhas', 'canceled', false, null],
    [2, '15:30', 'Renata Dias', 'Coloração', 'confirmed', false, at(1, '16:00')],
    [4, '09:30', 'Paula Mendes', 'Corte feminino', 'confirmed', true, null],
    [4, '13:00', 'Sofia Rocha', 'Laser CO2', 'no_show', false, null],
  ] as const
  return {
    appointments: rows.map(([offset, time, client, service, status, paid, previous], index) => ({
      id: `a1b2c3d4-0000-4000-8000-0000000003${index}0`,
      starts_at: at(offset, time),
      ends_at: at(
        offset,
        `${String(Number(time.slice(0, 2)) + 1).padStart(2, '0')}${time.slice(2)}`,
      ),
      previous_starts_at: previous,
      status,
      override_reasons: index === 1 ? ['overlap'] : [],
      notes: null,
      price_cents: 12000 + index * 2000,
      paid,
      client_id: 'a1b2c3d4-0000-4000-8000-000000000101',
      client_name: client,
      client_phone: '+5511987654321',
      client_notes: index === 1 ? 'Alergia a amônia. Gestante (2º trimestre).' : null,
      service_name: service,
      professional_name: qaPeople[index % 2].name,
    })),
    clients: [
      ...qaCreatedClients,
      ...['Juliana Lima', 'Camila Santos', 'Beatriz Alves'].map((display_name, index) => ({
        id: `a1b2c3d4-0000-4000-8000-00000000010${index + 1}`,
        display_name,
        contact_phone: '+5511987654321',
        photo_url: index === 0 ? qaPhoto : null,
      })),
    ],
    services: services.map(([id, name, , price_cents, mode], index) => {
      const dates =
        mode === 'manual_release'
          ? qaExtras.equipment.flatMap((device) =>
              device.serviceIds.includes(id)
                ? device.rentals.flatMap((rental) =>
                    Array.from(
                      {
                        length:
                          1 + (Date.parse(rental.endsOn) - Date.parse(rental.startsOn)) / 86400000,
                      },
                      (_, offset) =>
                        new Date(Date.parse(rental.startsOn) + offset * 86400000)
                          .toISOString()
                          .slice(0, 10),
                    ),
                  )
                : [],
            )
          : null
      return {
        rental_dates: dates,
        rental_hours:
          dates &&
          Object.fromEntries(
            dates.map((day) => [
              day,
              [
                [480, 720],
                [780, 1080],
              ],
            ]),
          ),
        id,
        name,
        duration_minutes: index === 1 ? 240 : 60,
        price_cents,
        price_type: 'fixed',
      }
    }),
    professionals: qaPeople.map(({ id, name }, index) => ({
      id,
      display_name: name,
      photo_url: index === 0 ? qaPhoto : null,
    })),
    closures: qaClosures(at),
    location: { city: 'São Paulo', state: 'SP' },
    weeklyAvailability: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
      weekday,
      is_available: weekday > 0 && weekday < 6,
      periods:
        weekday > 0 && weekday < 6
          ? [
              { start: '08:00', end: '12:00' },
              { start: '13:00', end: '18:00' },
            ]
          : [],
    })),
    overrides: [
      {
        local_date: at(3, '00:00').slice(0, 10),
        is_available: false,
        periods: [],
        reason: 'Feriado',
      },
    ],
    professionalAvailability: [],
    timezone: 'America/Sao_Paulo',
    canManage: true,
    canManageHours: true,
    canManageTeam: true,
    canCharge: true,
    canOpenClients: true,
  }
}

const qaActivity = [
  [
    'appointments',
    'INSERT',
    'Cecília Araújo',
    'Corte feminino · 14:30',
    'Ana Recepção',
    'unread',
    4,
  ],
  ['clinic_clients', 'INSERT', 'Beatriz Lopes', null, 'Ana Recepção', 'unread', 22],
  ['finance_entries', 'INSERT', 'Tintura Lumière', '120,00', 'Maria Aparecida', 'unread', 70],
  ['services', 'UPDATE', 'Coloração', null, 'Joana Lima', 'read', 180],
  ['promotions', 'INSERT', 'Semana da noiva', '20%', 'Maria Aparecida', 'read', 1500],
  ['inventory_movements', 'INSERT', 'Esmalte rosa', 'Saída de 2 un', 'Joana Lima', 'read', 2900],
  ['media_items', 'INSERT', 'Antes e depois', null, 'Joana Lima', 'archived', 4000],
].map(([entity, action, label, detail, actor, state, minutes], index) => ({
  id: `00000000-0000-4000-8000-00000000000${index}`,
  entity,
  action,
  label,
  detail,
  actor,
  state,
  createdAt: minutesAgo(minutes as number),
}))
const qaDismissed = new Set<string>()
const qaAnnouncements = [
  {
    id: 'a9000000-0000-4000-8000-000000000001',
    title: 'Manutenção hoje à meia-noite',
    body: 'O Luminix fica fora do ar por cerca de 10 minutos, a partir das 00:00.\nOs agendamentos já feitos não mudam.',
    tone: 'warning',
    kind: 'manutencao',
    ctaLabel: null,
    ctaUrl: null,
  },
  {
    id: 'a9000000-0000-4000-8000-000000000002',
    title: 'Agora dá para conferir o Pix pelo celular',
    body: 'Quando a cliente avisa que pagou o sinal, o aviso aparece na tela na hora. Você confere no extrato, confirma e a reserva fica garantida.\n\nTambém melhoramos a lista de presentes: os pagos aparecem primeiro, e dá para falar com a cliente pelo WhatsApp sem sair da página.',
    tone: 'success',
    kind: 'novidade',
    ctaLabel: 'Ver novidade',
    ctaUrl: 'https://luminix.beauty',
  },
]
const qaNotices = [
  {
    id: 'rental-qa',
    tone: 'info',
    title: 'Quando o Ultraformer estará disponível este mês?',
    text: 'Escolha a data e o horário da locação para liberar os tratamentos na agenda.',
    action: {
      label: 'Ir',
      target: 'servicos',
      tab: 'equipment',
      equipmentId: 'a1b2c3d4-0000-4000-8000-000000000802',
    },
  },

  {
    id: 'open-appointments-qa',
    tone: 'warning',
    title: '2 atendimentos já passaram sem conclusão',
    text: 'Marque como concluído ou falta para manter o financeiro certinho.',
    action: { label: 'Ver no Início', target: 'inicio' },
  },
  {
    id: 'low-stock-qa',
    tone: 'warning',
    title: 'Esmalte rosa está acabando',
    text: 'Restam 2 unidades. O mínimo é 5.',
    action: { label: 'Ver estoque', target: 'estoque' },
  },
  {
    id: 'birthdays-qa',
    tone: 'success',
    title: 'Hoje é aniversário de Cecília Araújo',
    text: 'Que tal mandar uma mensagem com um mimo?',
    action: { label: 'Abrir Marketing', target: 'marketing' },
  },
]
const qaSearch: Record<string, { id: string; title: string; detail: string }[]> = {
  clients: [
    { id: 'c1', title: 'Cecília Araújo', detail: '(11) 98765-0000' },
    { id: 'c2', title: 'Beatriz Lopes', detail: '(11) 91234-5678' },
  ],
  services: [
    { id: 's1', title: 'Coloração', detail: 'Cabelo · R$ 200,00' },
    { id: 's2', title: 'Corte feminino', detail: 'Cabelo · R$ 120,00' },
  ],
  promotions: [{ id: 'p1', title: 'Semana da noiva', detail: '20% · até 15/11' }],
  appointments: [{ id: 'a1', title: 'Cecília Araújo · Corte feminino', detail: 'Hoje, 14:30' }],
  professionals: [{ id: 'r1', title: 'Joana Lima', detail: 'Cabeleireira' }],
  inventory: [{ id: 'i1', title: 'Esmalte rosa', detail: '2 un' }],
  finance: [{ id: 'f1', title: 'Tintura Lumière', detail: 'Despesa · R$ 120,00' }],
  media: [],
}
// Stand-in for a photo sent through the client area.
const qaPhoto =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#c9a27e"/><circle cx="32" cy="26" r="12" fill="#5b3a2a"/><rect x="12" y="42" width="40" height="30" rx="16" fill="#5b3a2a"/></svg>',
  )
const qaAgo = (days: number) => new Date(Date.now() - days * 86400000).toISOString()
const qaClients = [
  [
    'Cecília Araújo',
    '+5511987650000',
    8,
    96000,
    12,
    -3,
    240,
    'Alergia a amônia. Gestante (2º trimestre).',
  ],
  ['Beatriz Lopes', '+5511912345678', 3, 36000, 75, null, 200, null],
  ['Juliana Lima', '+5511955554444', 0, 0, null, -6, 4, null],
  ['Camila Santos', null, 1, 12000, 20, null, 18, 'Prefere atendimento à tarde.'],
  ['Marina Duarte', '+5511944443333', 14, 210000, 6, -10, 400, null],
  ['Renata Prado', '+5511933332222', 2, 24000, 130, null, 300, null],
].map(([name, phone, completed, spent, last, next, since, notes], index) => ({
  id: `qa-client-${index}`,
  display_name: name as string,
  contact_phone: phone as string | null,
  contact_email: index === 3 ? 'camila@example.com' : null,
  birth_date:
    index % 2 ? '1990-03-12' : `1991-${String(new Date().getMonth() + 1).padStart(2, '0')}-18`,
  notes: notes as string | null,
  status: index === 5 ? 'archived' : 'active',
  created_at: qaAgo(since as number),
  sex: 'female',
  marketing_opt_in: index % 2 === 0,
  linked: index === 0,
  account_photo: index === 0,
  tax_id_masked: null,
  appointment_count: (completed as number) + (next == null ? 0 : 1),
  completed_count: completed as number,
  spent_cents: spent as number,
  last_visit_at: last == null ? null : qaAgo(last as number),
  next_visit_at: next == null ? null : qaAgo(next as number),
  anamnesis:
    index === 0
      ? { level: 2, answeredAt: qaAgo(40), by: 'staff' }
      : index === 4
        ? { level: 2, answeredAt: qaAgo(500), by: 'client' }
        : null,
}))

// Plan in grace (ADR-039): trial ended 3 days ago, 4 days left before read-only.
const qaAccess = {
  state: 'grace' as const,
  trialEndsAt: qaAgo(3),
  paidUntil: null,
  graceEndsAt: qaAgo(-4),
  plan: null,
  paymentMethod: null,
  cardStatus: null,
  cancelAtPeriodEnd: false,
  complimentary: false,
  hasCustomer: false,
}

const qaAnamnesis = {
  version: 2,
  level: 2,
  answeredAt: qaAgo(40),
  answers: {
    sex: 'female',
    birthDate: '1991-04-18',
    allergies: 'yes',
    allergiesDetails: 'Amônia',
    cosmeticAllergy: 'no',
    diagnosedDisease: 'no',
    medicalTreatment: 'no',
    continuousMedications: 'no',
    pregnant: 'yes',
    aestheticReaction: 'no',
  },
}

const qaExtras = {
  canManage: true,
  canFinance: true,
  packages: [
    {
      id: 'a1b2c3d4-0000-4000-8000-000000000701',
      serviceId: 'a1b2c3d4-0000-4000-8000-000000000003',
      name: 'Limpeza de pele · 4 sessões',
      sessions: 4,
      priceCents: 60000,
      validityDays: 180,
      status: 'active',
      sold: 6,
      activeSold: 3,
    },
    {
      id: 'a1b2c3d4-0000-4000-8000-000000000702',
      serviceId: 'a1b2c3d4-0000-4000-8000-000000000005',
      name: 'Laser CO2 · 3 sessões',
      sessions: 3,
      priceCents: 135000,
      validityDays: 120,
      status: 'active',
      sold: 2,
      activeSold: 1,
    },
  ],
  equipment: [
    {
      id: 'a1b2c3d4-0000-4000-8000-000000000802',
      name: 'Ultraformer',
      supplier: '',
      defaultCostCents: null,
      status: 'active',
      serviceIds: [] as string[],
      rentals: [],
    },

    {
      id: 'a1b2c3d4-0000-4000-8000-000000000801',
      name: 'Laser CO2 fracionado',
      supplier: 'Locadora Bella Tech',
      defaultCostCents: 90000,
      status: 'active',
      serviceIds: ['a1b2c3d4-0000-4000-8000-000000000005'],
      rentals: [
        {
          id: 'a1b2c3d4-0000-4000-8000-000000000811',
          startsOn: qaAgo(-8).slice(0, 10),
          endsOn: qaAgo(-8).slice(0, 10),
          costCents: 90000,
          note: '',
          inFinance: true,
        },
        {
          id: 'a1b2c3d4-0000-4000-8000-000000000812',
          startsOn: qaAgo(-22).slice(0, 10),
          endsOn: qaAgo(-23).slice(0, 10),
          costCents: 160000,
          note: 'Dois dias',
          inFinance: false,
        },
      ],
    },
  ],
}
const qaFold = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Estúdio IA: dados de exemplo, sem chamar a IA. */
const qaAi = {
  enabled: true,
  canManage: true,
  identity: {
    primary: '#0c4a3e',
    secondary: '#3f9b83',
    accent: '#f3e9d6',
    intensity: 'vivid',
    typography: 'auto',
    sophistication: 'premium',
    boldness: 'balanced',
    textAmount: 'little',
    photos: 'auto',
    geometry: 'medium',
    families: [],
    tone: 'Acolhedor',
    avoid: [],
  },
  savedIdentity: {},
  spaceTheme: 'rosa',
  themes: [
    { id: 'rosa', primary: '#c2255c', secondary: '#5c0f2c', accent: '#ffd6e5' },
    { id: 'verde', primary: '#0c4a3e', secondary: '#3f9b83', accent: '#f3e9d6' },
  ],
  beforeAfterPhotos: [
    ['f1', 'Antes', 'cl1', 'Fernanda Rocha', '/marketing/foto-estetica.webp'],
    ['f2', 'Depois', 'cl1', 'Fernanda Rocha', '/marketing/foto-massagem.webp'],
    ['f3', 'Mechas', 'cl2', 'Ana Souza', '/marketing/foto-salao.webp'],
  ].map(([id, title, clientId, clientName, url]) => ({
    id,
    title,
    clientId,
    clientName,
    url,
    folder: 'other',
  })),
  palette: {},
  hasLogo: false,
  business: { whatsapp: '+5511900000000', instagram: null },
  families: [
    { id: 'bold_editorial', label: 'Editorial marcante', use: '' },
    { id: 'luxury_beauty', label: 'Beleza de luxo', use: '' },
    { id: 'commercial_impact', label: 'Oferta com impacto', use: '' },
  ],
  services: [
    ['s1', 'Limpeza de pele', 'Facial', 16000],
    ['s2', 'Peeling de diamante', 'Facial', 18000],
    ['s3', 'Massagem relaxante', 'Corporal', 14000],
    ['s4', 'Drenagem linfática', 'Corporal', 15000],
    ['s5', 'Manicure', 'Unhas', 5000],
  ].map(([id, name, category, priceCents]) => ({
    id,
    name,
    category,
    priceCents,
    priceType: 'fixed',
  })),
  promotions: [],
  photos: [],
  usage: { images: 4, imageLimit: 20 },
}
const qaPiece = (id: string, format: string, status: string) => ({
  id,
  format,
  mode: 'hybrid',
  status,
  family: 'bold_editorial',
  version: 1,
  errorCode: null,
  issues: status === 'attention' ? ['Há texto com pouco contraste.'] : [],
  creativeId: id,
  approval: 'draft',
  caption: 'Um momento de cuidado para a sua pele. Agende o seu horário.',
  rating: null,
  appBanner: format === 'banner' ? 'pending' : null,
  editable: true,
  content: { headline: 'Pele\nem pausa', subtitle: 'Limpeza de pele', cta: 'Saiba mais' },
  palette: { primary: '#0c4a3e' },
  thumbUrl: status === 'generating' ? null : '/marketing/foto-estetica.webp',
  imageUrl: status === 'generating' ? null : '/marketing/foto-estetica.webp',
  downloadUrl: '/marketing/foto-estetica.webp',
})
const qaBanner = (id: string, approved: boolean, days: number) => ({
  ...qaPiece(id, 'banner', 'ready'),
  appBanner: approved ? 'approved' : 'removed',
  rentalBanner: true,
  bannerUntil: new Date(Date.now() + days * 86_400_000).toLocaleDateString('en-CA'),
  activeDays: approved ? 3 : null,
  archived: days < 0,
})
const qaAiCampaigns = {
  canManage: true,
  campaigns: [
    {
      id: 'c1',
      title: 'Limpeza de pele',
      kind: 'campaign',
      createdAt: new Date().toISOString(),
      idea: 'Um respiro no meio da semana',
      caption: '',
      whatsapp: 'Oi! Tem horário para a sua limpeza de pele.',
      pieces: [
        qaPiece('p1', 'portrait', 'ready'),
        qaPiece('p2', 'story', 'attention'),
        qaPiece('p3', 'banner', 'generating'),
        qaBanner('b1', true, 6),
        qaBanner('b2', false, 12),
        qaBanner('b3', false, -2),
      ],
    },
    {
      id: 'c2',
      title: 'Semana da cor',
      kind: 'campaign',
      createdAt: new Date().toISOString(),
      idea: '',
      caption: 'Semana da cor no Studio ✨',
      whatsapp: '',
      promotionId: (fixtures.catalog as Catalog).promotions[0]?.id,
      pieces: [qaPiece('p4', 'portrait', 'ready')],
    },
    {
      id: 'c3',
      title: 'Limpeza de pele · 4 sessões',
      kind: 'single',
      createdAt: new Date().toISOString(),
      idea: '',
      caption: '',
      whatsapp: '',
      packageId: 'a1b2c3d4-0000-4000-8000-000000000701',
      pieces: [qaPiece('p5', 'story', 'ready')],
    },
  ],
}

export default function QASettings({
  view,
  tab,
  section,
  demo = false,
}: {
  view: 'settings' | 'editor'
  tab?: string
  section?: string
  demo?: boolean
}) {
  const baseApi = useMemo<ClinicApi>(() => {
    const planned = new Map<string, PlanPiece>()
    const savedPosts = new Map<string, Record<string, unknown>>()
    const removedPosts = new Set<string>()
    const videos = new Map<string, string>()
    const automation = {
      birthdayAuto: { whatsapp: true, email: true, gift: '', voucher: null as unknown },
      winbackAuto: { whatsapp: false, email: false, days: 60, voucher: null as unknown },
    }
    const libraryItems = new Map<string, string>()
    const uploads = new Map<string, string>()
    const savedBrand = new Map<string, Brand>()
    const defaultBrand: Brand = {
      voice: 'Acolhedora e próxima, com poucos emojis',
      audience: '',
      wordsUse: ['autocuidado', 'pele leve'],
      wordsAvoid: ['barato'],
      hashtags: ['#espacokw'],
      highlights: ['Limpeza de pele'],
      rules: '',
      variables: { paleta: 'rosa e dourado' },
      updatedAt: null,
    }
    const day = (offset: number) => {
      const date = new Date(Date.now() + offset * 86_400_000)
      return date.toLocaleDateString('en-CA')
    }
    return {
      ready: true,
      async get<T>(path: string, query?: Record<string, string>) {
        await wait(demo ? 120 : 700)
        if (path === 'slug' && query?.check) {
          const taken = ['lumiere', 'studio'].includes(query.check)
          return {
            ...(fixtures.slug as object),
            check: { slug: query.check, available: !taken, problem: taken ? 'taken' : null },
            suggestion: taken ? `${query.check}-sp` : null,
          } as T
        }
        if (path === 'activity') {
          const items = qaActivity.filter((item) =>
            query?.view === 'archived' ? item.state === 'archived' : item.state !== 'archived',
          )
          return {
            items: query?.entity ? items.filter((item) => item.entity === query.entity) : items,
            unread: qaActivity.filter((item) => item.state === 'unread').length,
            nextBefore: null,
          } as T
        }
        if (path === 'first-steps')
          return { services: 6, hours: true, published: false, clients: 3, appointments: 4 } as T
        if (path === 'announcements')
          return {
            announcements: qaAnnouncements.filter((item) => !qaDismissed.has(item.id)),
          } as T
        if (path === 'notices')
          return {
            notices: [
              {
                id: 'art-qa',
                tone: 'info',
                title: 'Estamos gerando sua imagem',
                text: 'Leva cerca de um minuto. Toque em Ir para acompanhar.',
                action: { label: 'Ir', target: 'marketing', tab: 'studio' },
                loading: true,
              },
              ...qaNotices,
            ],
          } as T
        if (path === 'settings/anamnesis')
          return {
            level: null,
            suggestedLevel: 3,
            effectiveLevel: 3,
            extra: [
              { id: 'xlentes', label: 'Usa lente de contato?', kind: 'yesno', required: true },
            ],
            hidden: ['habits'],
            validityMonths: 6,
            askDiscovery: true,
          } as T
        if (path === 'search') {
          const needle = qaFold(query?.q ?? '')
          return {
            q: query?.q,
            groups: Object.fromEntries(
              Object.entries(qaSearch).map(([key, rows]) => [
                key,
                rows.filter((row) => qaFold(`${row.title} ${row.detail}`).includes(needle)),
              ]),
            ),
          } as T
        }
        if (path.startsWith('library/items') && !fixtures[path]) return { items: [] } as T
        if (path === 'marketing')
          return {
            ...(fixtures.marketing as object),
            today: day(0),
            ...automation,
            sent: [
              {
                clientId: 'bd3',
                reason: 'birthday',
                channel: 'whatsapp',
                sentAt: new Date().toISOString(),
              },
            ],
            vouchers: [{ clientId: 'bd3', reason: 'birthday', expiresOn: day(30), used: false }],
            canIssueVouchers: true,
            whatsappAuto: { birthday: true, winback: false },
            birthdays: [-9, -3, -1, 0, 0, 2, 3, 8, 15].map((offset, index) => {
              const date = day(offset)
              return {
                id: `bd${index}`,
                name: [
                  'Fernanda Rocha',
                  'Ana Souza',
                  'Beatriz Lopes',
                  'Cecília Araújo',
                  'Daniela Prado',
                  'Eliane Costa',
                  'Flávia Nunes',
                  'Gabriela Dias',
                  'Helena Reis',
                ][index],
                phone: '+5511987654321',
                email: index % 2 ? null : 'cliente@example.com',
                optIn: index % 3 !== 0,
                whatsappOk: true,
                month: Number(date.slice(5, 7)),
                day: Number(date.slice(8, 10)),
              }
            }),
            inactive: Array.from({ length: 12 }, (_, index) => ({
              id: `in${index}`,
              name: `Cliente sumida ${index + 1}`,
              phone: '+5511987654321',
              email: null,
              optIn: false,
              lastVisit: '2026-08-20T12:00:00.000Z',
            })),
          } as T
        if (path === 'marketing/ai') return qaAi as T
        if (path === 'marketing/ai/campaigns') return qaAiCampaigns as T
        if (path === 'marketing/ai/app-banners')
          return {
            canManage: true,
            banners: [
              { id: 'b1', title: 'Depilação a laser', status: 'approved', endsOn: day(6) },
              { id: 'b2', title: 'Semana da cor', status: 'pending', endsOn: null },
            ].map((item) => ({ ...item, thumbUrl: null })),
          } as T
        if (path === 'catalog') {
          const catalog = fixtures.catalog as Catalog
          return {
            ...catalog,
            today: day(0),
            promotions: catalog.promotions.map((item) => ({
              ...item,
              name: 'Semana da cor',
              startsOn: day(-2),
              endsOn: day(5),
            })),
          } as T
        }
        if (path === 'marketing/brand') {
          const marketingBrand = savedBrand.get(path) ?? defaultBrand
          return {
            canManage: true,
            brand: marketingBrand,
            identity: {
              name: 'Studio Lumière',
              kind: 'studio',
              theme: 'rosa',
              logoUrl: libraryItems.get(marketingBrand.variables['marca.logo'] ?? '') ?? null,
            },
          } as T
        }
        if (path === 'marketing/creatives')
          return {
            canManage: true,
            creatives: [
              ...Array.from(planned.values(), ({ id, creative, post }) => ({
                ...creative,
                id,
                source: 'manual',
                status: 'draft',
                prompt: '',
                notes: '',
                hashtags: creative.hashtags ?? [],
                postId: post ? id : null,
                mediaUrl: libraryItems.get(creative.mediaItemId ?? '') ?? null,
              })),
              ...[
                ['Arte da promoção de terça', 'image', 'ai', 'draft'],
                ['Carrossel antes e depois', 'carousel', 'manual', 'approved'],
                ['Legenda de aniversário', 'text', 'manual', 'published'],
              ].map(([title, kind, source, status], index) => ({
                id: `c-${index}`,
                title,
                kind,
                source,
                status,
                caption: 'Terça é dia de cuidar de você ✨ Agende pelo link da bio.',
                hashtags: ['#limpezadepele', '#autocuidado'],
                prompt:
                  source === 'ai' ? 'Rosto com pele iluminada, fundo rosa claro, luz suave' : '',
                notes: '',
                variables: source === 'ai' ? { modelo: 'mulher 30 anos' } : {},
                mediaItemId: null,
                postId: null,
                createdAt: null,
                updatedAt: null,
                mediaUrl: null,
              })),
            ],
          } as T
        if (path.startsWith('marketing/posts')) {
          const params = new URLSearchParams(path.split('?')[1])
          const from = params.get('from')
          const to = params.get('to')
          const defaults = {
            canManage: true,
            posts: [
              ...Array.from(planned.values()).flatMap(({ id, creative, post }) =>
                post
                  ? [
                      {
                        ...post,
                        id,
                        status: 'planned',
                        scheduledTime: null,
                        variables: creative.variables,
                        mediaItemId: creative.mediaItemId ?? null,
                        mediaUrl: libraryItems.get(creative.mediaItemId ?? '') ?? null,
                      },
                    ]
                  : [],
              ),
              ...[
                ['Dica pós-depilação', null, 'post', 'idea'],
                ['Promoção de terça no story', day(0), 'stories', 'planned'],
                ['Antes e depois da limpeza', day(1), 'carousel', 'planned'],
                ['Bastidores da semana', day(3), 'reels', 'planned'],
                ['Promo de terça', day(-2), 'stories', 'published'],
              ].map(([title, date, format, status], index) => ({
                id: `p-${index}`,
                title,
                caption: 'Legenda de exemplo ✨',
                scheduledOn: date,
                scheduledTime: date ? '18:00' : null,
                channels: ['instagram'],
                format,
                status,
                mediaItemId: null,
              })),
            ],
          }
          const all = new Map<string, Record<string, unknown>>(
            defaults.posts.map((item) => [item.id, item as Record<string, unknown>]),
          )
          for (const [id, item] of savedPosts) all.set(id, { ...all.get(id), ...item, id })
          return {
            canManage: true,
            posts: [...all.values()].filter((item) => {
              const on = item.scheduledOn as string | null
              return (
                !removedPosts.has(item.id as string) &&
                (!on || ((!from || on >= from) && (!to || on <= to)))
              )
            }),
          } as T
        }
        if (path === 'agenda') return qaAgenda() as T
        if (path === 'billing')
          return {
            access: qaAccess,
            plans: [
              { id: 'monthly', label: 'Mensal', cents: 9990, months: 1 },
              { id: 'annual', label: 'Anual', cents: 90000, months: 12 },
            ],
            methods: ['card', 'pix'],
            available: false,
          } as T
        if (path === 'closures') return { closures: qaAgenda().closures } as T
        if (path === 'account')
          return {
            name: 'Maria Aparecida',
            email: 'maria@example.com',
            role: 'owner',
            photo: null,
          } as T
        if (/^clients\/[^/]+\/photo$/.test(path)) return { photo: qaPhoto } as T
        if (path === 'contacts')
          return {
            total: qaContacts.length,
            contacts: qaContacts
              .filter((item) => qaFold(item.name).includes(qaFold(query?.q ?? '')))
              .slice(0, 60),
          } as T
        if (path === 'clients') {
          const rows = qaClients.filter(
            (client) =>
              (!query?.status || query.status === 'all' || client.status === query.status) &&
              qaFold(client.display_name).includes(qaFold(query?.q ?? '')),
          )
          return { canSeeMoney: true, canIssueVouchers: true, clients: rows } as T
        }
        if (/^appointments\/[^/]+\/supplies$/.test(path))
          return {
            supplies: [
              {
                itemId: 'i2',
                name: 'Shampoo profissional',
                unit: 'ml',
                quantity: 40,
                stock: 2350,
                consumed: null,
              },
              {
                itemId: 'i3',
                name: 'Luvas descartáveis',
                unit: 'un',
                quantity: 2,
                stock: 120,
                consumed: null,
              },
            ],
          } as T
        if (path === 'catalog/extras') return structuredClone(qaExtras) as T
        if (/^clients\/[^/]+\/packages$/.test(path))
          return {
            packages: [
              {
                id: 'cp1',
                serviceId: 'a1b2c3d4-0000-4000-8000-000000000003',
                name: 'Limpeza de pele · 4 sessões',
                sessionsTotal: 4,
                used: 3,
                done: 2,
                left: 1,
                priceCents: 60000,
                soldOn: qaAgo(60).slice(0, 10),
                expiresOn: qaAgo(-120).slice(0, 10),
                status: 'active',
              },
            ],
          } as T
        if (/^clients\/[^/]+\/vouchers$/.test(path)) return { vouchers: [] } as T
        if (path.startsWith('clients/'))
          return {
            anamnesis: {
              // qa-client-0 in Clientes; the agenda fixture books everyone as client …0101.
              record:
                path.includes('qa-client-0') || path.endsWith('-000000000101') ? qaAnamnesis : null,
              shared: false,
              requiredLevel: 2,
            },
            client: {
              contact_phone: '+5511987654321',
              contact_email: 'cliente@example.com',
              birth_date: '1991-04-18',
              notes: 'Alergia a amônia. Gestante (2º trimestre).',
            },
            history: [
              {
                id: 'h1',
                starts_at: '2026-10-02T13:00:00Z',
                status: 'completed',
                service_name: 'Coloração',
                professional_name: 'Joana Lima',
                price_cents: 20000,
              },
              {
                id: 'h2',
                starts_at: '2026-09-04T13:00:00Z',
                status: 'completed',
                service_name: 'Corte feminino',
                professional_name: null,
                price_cents: 12000,
              },
            ],
          } as T
        if (path === 'team')
          return {
            selfMembershipId: 'm-owner',
            clinicHours: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
              weekday,
              enabled: weekday > 0,
              start: '08:00',
              end: '19:00',
              breaks: [],
            })),
            services: services.map(([id, name, category]) => ({
              id,
              name,
              category,
              sensitive: false,
              audience: 'all',
            })),
            professionals: qaPeople.map((person, index) => ({
              ...person,
              role: 'Cabeleireira',
              gender: 'female',
              audience: 'all',
              membershipId: index === 0 ? 'm-joana' : 'm-owner',
              attends: true,
              commissionBps: index === 0 ? 1550 : null,
              photoAssetId: '',
              photoUrl: null,
              serviceIds: [services[0][0]],
              serviceAudiences: {},
              days: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
                weekday,
                enabled: weekday > 0 && weekday < 6 - index,
                start: '09:00',
                end: '18:00',
                breaks: [{ start: '12:00', end: '13:00' }],
              })),
            })),
          } as T
        if (path.startsWith('reports'))
          return {
            slots: Array.from({ length: 30 }, (_, index) => ({
              weekday: index % 6,
              hour: 9 + ((index * 3) % 9),
              count: 1 + (index % 5),
            })),

            from: '2026-11-01',
            to: '2026-11-09',
            appointments: {
              total: 46,
              byStatus: {
                completed: { count: 38, cents: 512000 },
                no_show: { count: 3, cents: 0 },
                canceled: { count: 5, cents: 0 },
              },
              averageTicketCents: 13470,
              noShowRate: 0.073,
              cancelRate: 0.108,
            },
            finance: { incomeCents: 482000, expenseCents: 61000, balanceCents: 421000 },
            newClients: 4,
            topServices: [
              { name: 'Corte feminino', count: 18, cents: 216000 },
              { name: 'Coloração', count: 9, cents: 180000 },
              { name: 'Limpeza de pele', count: 7, cents: 126000 },
            ],
            professionals: [
              { name: 'Joana Lima', count: 27, cents: 330000 },
              { name: 'Maria Aparecida', count: 19, cents: 192000 },
            ],
            daily: Array.from({ length: 9 }, (_, index) => ({
              day: `2026-11-0${index + 1}`,
              appointments: [4, 6, 5, 7, 3, 0, 6, 8, 4][index],
              incomeCents: [48000, 72000, 51000, 90000, 36000, 0, 66000, 98000, 21000][index],
              expenseCents: [9000, 0, 12000, 3000, 25000, 0, 0, 8000, 4000][index],
            })),
            previous: {
              from: '2026-10-23',
              to: '2026-10-31',
              appointments: 39,
              averageTicketCents: 12900,
              incomeCents: 410000,
              expenseCents: 72000,
              newClients: 4,
            },
            weekdays: [6, 7, 8, 5, 11, 9, 0],
            hours: [
              { hour: 9, count: 6 },
              { hour: 10, count: 8 },
              { hour: 14, count: 12 },
              { hour: 16, count: 9 },
              { hour: 18, count: 5 },
            ],
            expenseCategories: [
              { name: 'Aluguel de aparelhos', cents: 34000, count: 2 },
              { name: 'Produtos', cents: 19000, count: 4 },
              { name: 'Contas', cents: 8000, count: 1 },
            ],
            incomeMethods: [
              { method: 'pix', cents: 268000, count: 21 },
              { method: 'credit', cents: 132000, count: 9 },
              { method: 'cash', cents: 82000, count: 8 },
            ],
            clientsServed: { total: 31, returning: 22 },
          } as T
        return structuredClone(fixtures[path]) as T
      },
      async put<T>(path: string, body: unknown) {
        await wait(600)
        if (path.startsWith('marketing/posts/')) {
          const post = body as { attachments?: { kind: string; id: string }[] }
          savedPosts.set(path.split('/')[2]!, {
            ...post,
            attachments: (post.attachments ?? []).map(({ kind, id }) => {
              const url = videos.get(id) ?? libraryItems.get(id) ?? '/marketing/foto-estetica.webp'
              return { kind, id, url, thumbUrl: kind === 'video' ? null : url }
            }),
          })
        }
        if (path === 'marketing/birthday') Object.assign(automation.birthdayAuto, body as object)
        if (path === 'marketing/winback') Object.assign(automation.winbackAuto, body as object)
        if (path === 'marketing/brand')
          savedBrand.set(path, { ...(body as Brand), updatedAt: new Date().toISOString() })
        return { saved: true } as T
      },
      async del<T>() {
        return {} as T
      },
      async post<T>(path: string, body?: unknown) {
        await wait(600)
        if (/^marketing\/posts\/[^/]+\/remove$/.test(path)) removedPosts.add(path.split('/')[2]!)
        if (path.startsWith('marketing/ai/app-banners/')) {
          const piece = qaAiCampaigns.campaigns[0]!.pieces.find((p) => p.id === path.split('/')[3])
          if (piece)
            Object.assign(piece, {
              appBanner: (body as { approved: boolean }).approved ? 'approved' : 'removed',
              activeDays: (body as { approved: boolean }).approved ? 0 : null,
            })
        }
        if (path === 'marketing/ai/captions')
          return {
            captions: [
              'Um respiro no meio da semana para a sua pele. Vem?',
              'Seu momento de cuidado tem horário marcado.',
            ],
            whatsapp: 'Oi!',
            hashtags: ['#autocuidado'],
          } as T
        if (path === 'whatsapp/creative-to-space') return { status: 'accepted', phone: '4321' } as T
        if (path === 'marketing/plan') {
          const { pieces } = body as { pieces: PlanPiece[] }
          for (const piece of pieces) planned.set(piece.id, piece)
          return { ids: pieces.map(({ id }) => id) } as T
        }
        if (path === 'library/items') {
          const { assetId } = body as { assetId: string }
          const id = crypto.randomUUID()
          libraryItems.set(id, uploads.get(assetId) ?? '')
          return { id } as T
        }
        if (/^announcements\/.+\/dismiss$/.test(path)) {
          qaDismissed.add(path.split('/')[1]!)
          return { dismissed: true } as T
        }
        if (path === 'activity/state') {
          const { ids, all, state } = body as { ids?: string[]; all?: boolean; state: string }
          for (const item of qaActivity)
            if (all ? item.state === 'unread' : ids?.includes(item.id))
              item.state = state === 'hidden' ? 'gone' : state
          for (let index = qaActivity.length - 1; index >= 0; index--)
            if (qaActivity[index].state === 'gone') qaActivity.splice(index, 1)
          return { changed: 1 } as T
        }
        if (path === 'contacts') {
          const { contacts } = body as { contacts: { name: string; phone: string }[] }
          const fresh = contacts.filter((item) => !qaContacts.some((c) => c.phone === item.phone))
          qaContacts.push(...fresh.map((item) => ({ ...item, is_client: false })))
          return { added: fresh.length, total: qaContacts.length } as T
        }
        if (path === 'clients' && body && typeof body === 'object' && 'name' in body) {
          const client = {
            id: crypto.randomUUID(),
            display_name: String(body.name),
            contact_phone: 'phone' in body && body.phone ? String(body.phone) : null,
          }
          qaCreatedClients.unshift(client)
          return { client } as T
        }
        if (path === 'inventory/categories') return { changed: 1 } as T
        if (
          /^clients\/[^/]+\/vouchers$/.test(path) &&
          body &&
          typeof body === 'object' &&
          'id' in body
        )
          return { id: body.id, destination: 'app' } as T
        return (
          path === 'staff'
            ? { accountCreated: true, member: { id: 'x' } }
            : path === 'closures'
              ? { closure: { id: 'x' }, affectedAppointments: 1 }
              : { archived: true }
        ) as T
      },
      async sendAccessEmail() {
        await wait(400)
      },
      async sendAccessLink() {
        await wait(400)
      },
      async upload(_kind, file) {
        await wait(500)
        const result = { id: crypto.randomUUID(), url: URL.createObjectURL(file) }
        uploads.set(result.id, result.url)
        return result
      },
      async uploadVideo(file, onProgress) {
        await wait(500)
        onProgress?.(0.5)
        await wait(500)
        const id = crypto.randomUUID()
        const url = URL.createObjectURL(file)
        videos.set(id, url)
        return { id, url }
      },
      async postalCode() {
        await wait(400)
        return {
          street: 'Avenida Paulista',
          district: 'Bela Vista',
          city: 'São Paulo',
          state: 'SP',
        }
      },
    }
  }, [])
  if (demo && typeof window !== 'undefined' && !(window as { __demoIntro?: boolean }).__demoIntro) {
    // Prints sem as introduções de cada seção: tudo já "visto".
    ;(window as { __demoIntro?: boolean }).__demoIntro = true
    const original = Storage.prototype.getItem
    Storage.prototype.getItem = function (key: string) {
      return key.startsWith('luminix:intro:') ? '1' : original.call(this, key)
    }
  }
  const qaAccessNow = demo ? demoAccess : qaAccess
  const api = useMemo<ClinicApi>(() => {
    if (!demo) return baseApi
    return {
      ...baseApi,
      async get<T>(path: string, query?: Record<string, string>) {
        if (path === 'notices') return { notices: [] } as T
        if (path === 'announcements') return { announcements: [] } as T
        if (path === 'first-steps')
          return {
            services: 8,
            hours: true,
            published: true,
            clients: 140,
            appointments: 60,
            completed: true,
          } as T
        if (path === 'clients')
          return { canSeeMoney: true, canIssueVouchers: true, clients: demoClients } as T
        const result = (await baseApi.get<T>(path, query)) as Record<string, unknown>
        if (path === 'agenda')
          return {
            ...result,
            appointments: demoAgenda(),
            clients: demoClients.map((client) => ({
              id: client.id,
              display_name: client.display_name,
              contact_phone: client.contact_phone,
              photo_url: client.photo_url,
            })),
          } as T
        if (path === 'dashboard') return demoDashboard(result) as T
        if (path === 'profile') return demoProfile(result) as T
        if (path === 'billing') return { ...result, access: demoAccess } as T
        if (path === 'inventory') return demoInventory(result) as T
        if (path === 'marketing/ai/campaigns')
          return demoCampaigns(result as Parameters<typeof demoCampaigns>[0]) as T
        if (path === 'marketing/ai/app-banners') return demoBanners(result) as T
        if (path.startsWith('marketing')) return demoCreatives(result) as T
        return result as T
      },
    }
  }, [baseApi, demo])
  const clinic = {
    id: '00000000-0000-4000-8000-000000000000',
    name: demo ? 'Aurora Lume Estética' : 'Studio Lumière',
    slug: demo ? 'aurora-lume' : 'studio-lumiere',
    status: 'active',
  }
  return (
    <ClinicApiProvider value={api}>
      <SpaceThemeProvider initialTheme="rosa">
        {view === 'editor' ? (
          <>
            <SiteEditor clinic={{ ...clinic, theme: 'rosa' }} backHref="/qa-settings-local" />
            <SiteEditorTour backHref="/qa-settings-local?section=configuracoes" />
          </>
        ) : (
          <ManagerHome
            clinicName={clinic.name}
            trialEndsAt={qaAgo(-8)}
            access={qaAccessNow}
            canPay
            userName="Maria"
            canManageSettings
            initialSection={section ?? 'configuracoes'}
            initialSettingsTab={tab}
            workspace={{ api, clinicId: clinic.id, canAudit: true }}
            media={<MediaLibrary clinicId={clinic.id} />}
            panels={{
              agenda: ({ createSignal }) => (
                <AgendaPanel clinicId={clinic.id} createSignal={createSignal} />
              ),
              clientes: ({ createSignal, focus }) => (
                <ClientsPanel
                  clinicId={clinic.id}
                  clinicName={clinic.name}
                  createSignal={createSignal}
                  focus={focus}
                />
              ),
              inicio: ({ navigate }) => (
                <HomeDashboard
                  clinicId={clinic.id}
                  sections={allowedSections(qaPermissions)}
                  onNavigate={navigate}
                />
              ),
              servicos: ({ createSignal, navigate, focus }) => (
                <ServicesPanel
                  canSellPackages
                  clinicId={clinic.id}
                  createSignal={createSignal}
                  focus={focus}
                  onOpenTeam={() => navigate('Equipe e horários')}
                  onOpenMarketing={() => navigate('Marketing')}
                  clinicName={clinic.name}
                />
              ),
              financeiro: ({ createSignal }) => (
                <FinancePanel clinicId={clinic.id} createSignal={createSignal} />
              ),
              relatorios: () => <ReportsPanel clinicId={clinic.id} />,
              estoque: ({ createSignal, focus }) => (
                <InventoryPanel clinicId={clinic.id} createSignal={createSignal} focus={focus} />
              ),
              marketing: ({ navigate, tourOpen, focus }) => (
                <MarketingPanel
                  focus={focus}
                  clinicId={clinic.id}
                  clinicName={clinic.name}
                  onOpen={navigate}
                  tourOpen={tourOpen}
                />
              ),
            }}
            shareCode="KW-4374"
            settings={(current, open) => (
              <ClinicSettings
                tab={current}
                onOpen={open}
                clinic={clinic}
                shareCode="KW-4374"
                canContinueOnboarding
                permissions={[
                  'settings:manage',
                  'team:manage',
                  'professional:manage',
                  'clinic:manage',
                ]}
                ownName="Maria Aparecida"
              />
            )}
          />
        )}
      </SpaceThemeProvider>
    </ClinicApiProvider>
  )
}
