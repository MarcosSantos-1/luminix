import { isClinicRef } from '@/lib/clinic-ref'
import { staffApiChunkWrite, staffApiGet, staffApiWrite } from '@/lib/staff-api-proxy'

const id = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
// Closed list of nested read paths. Only the client detail (full CPF + history) today.
const videoPart = new RegExp(`^marketing/videos/${id}/parts/[0-9]{1,2}$`, 'i')
const reads = [
  new RegExp(`^clients/${id}$`, 'i'),
  new RegExp(`^clients/${id}/(photo|account-recovery)$`, 'i'),
  new RegExp(`^clients/${id}/identity-document$`, 'i'),
  new RegExp(`^catalog/services/${id}/supplies$`, 'i'),
  new RegExp(`^appointments/${id}/(supplies|home)$`, 'i'),
  /^catalog\/extras$/,
  new RegExp(`^clients/${id}/(packages|vouchers)$`, 'i'),
  /^marketing\/(posts|brand|creatives)$/,
  /^marketing\/ai(\/campaigns|\/instagram|\/app-banners)?$/,
  new RegExp(`^finance/team/${id}/appointments$`, 'i'),
  /^settings\/anamnesis$/,
  /^push\/config$/,
  /^whatsapp\/settings$/,
]
// Closed list of nested write paths (after /clinics/:clinicId/). Anything else is 404.
const writes: Record<'PUT' | 'POST' | 'DELETE', RegExp[]> = {
  DELETE: [new RegExp(`^marketing/ai/generations/${id}$`, 'i')],
  PUT: [
    /^whatsapp\/settings$/,
    new RegExp(`^catalog/services/${id}$`, 'i'),
    new RegExp(`^catalog/services/${id}/deposit$`, 'i'),
    new RegExp(`^catalog/services/${id}/maintenance$`, 'i'),
    new RegExp(`^catalog/promotions/${id}$`, 'i'),
    new RegExp(`^inventory/items/${id}$`, 'i'),
    new RegExp(
      `^appointments/${id}/(status|reschedule|home-proposal|check-in|complete|charge)$`,
      'i',
    ),
    new RegExp(`^catalog/services/${id}/supplies$`, 'i'),
    new RegExp(`^clients/${id}$`, 'i'),
    new RegExp(`^clients/${id}/(status|photo)$`, 'i'),
    new RegExp(`^finance/bills/${id}$`, 'i'),
    new RegExp(`^closures/${id}$`, 'i'),
    new RegExp(`^clients/${id}/anamnesis$`, 'i'),
    new RegExp(`^catalog/packages/${id}$`, 'i'),
    new RegExp(`^catalog/equipment/${id}$`, 'i'),
    new RegExp(`^marketing/(posts|creatives)/${id}$`, 'i'),
    /^marketing\/brand$/,
    /^marketing\/(birthday|winback)$/,
    new RegExp(`^marketing/ai/generations/${id}/caption$`, 'i'),
    /^marketing\/ai\/identity$/,
    new RegExp(`^marketing/ai/generations/${id}$`, 'i'),
    new RegExp(`^finance/team/${id}/settings$`, 'i'),
    /^settings\/anamnesis$/,
    /^settings\/gift-pix$/,
    /^push\/subscription$/,
  ],
  POST: [
    /^first-steps\/done$/,
    /^marketing\/(plan|videos)$/,
    new RegExp(`^marketing/videos/${id}/finish$`, 'i'),
    /^whatsapp\/(creative|creative-to-space|site-link)$/,
    /^marketing\/ai\/(campaigns|captions|app-banners)$/,
    /^marketing\/ai\/instagram\/(connect|complete|disconnect|publish)$/,
    new RegExp(`^marketing/ai/app-banners/${id}(/archive)?$`, 'i'),
    new RegExp(`^marketing/ai/campaigns/${id}/materials$`, 'i'),
    new RegExp(`^marketing/ai/generations/${id}/(feedback|redo)$`, 'i'),
    /^push\/unsubscribe$/,
    new RegExp(`^catalog/services/${id}/(status|remove)$`, 'i'),
    /^finance\/(entries|team-payments)$/,
    /^activity\/state$/,
    new RegExp(`^announcements/${id}/dismiss$`, 'i'),
    new RegExp(`^finance/entries/${id}/void$`, 'i'),
    new RegExp(`^inventory/items/${id}/(movements|archive)$`, 'i'),
    /^inventory\/categories$/,
    new RegExp(`^closures/${id}/remove$`, 'i'),
    new RegExp(`^catalog/packages/${id}/status$`, 'i'),
    new RegExp(`^clients/${id}/(packages|vouchers)$`, 'i'),
    new RegExp(`^client-packages/${id}/(cancel|payments)$`, 'i'),
    /^catalog\/equipment$/,
    new RegExp(`^catalog/equipment/${id}/(archive|rentals|remove)$`, 'i'),
    new RegExp(`^catalog/rentals/${id}/(remove|exclusive|availability)$`, 'i'),
    new RegExp(`^marketing/(posts|creatives)/${id}/remove$`, 'i'),
    new RegExp(`^appointments/${id}/deposit/(confirm|dispute|returned)$`, 'i'),
    new RegExp(`^gifts/${id}/pix/(confirm|dispute|cancel)$`, 'i'),
    new RegExp(`^appointments/${id}/(confirmation-link|whatsapp)$`, 'i'),
    new RegExp(`^appointments/${id}/refund$`, 'i'),
    new RegExp(`^clients/${id}/anamnesis-request$`, 'i'),
    new RegExp(`^clients/${id}/(invite|account-recovery)$`, 'i'),
    /^billing\/(checkout|portal)$/,
  ],
}

async function forward(
  method: 'PUT' | 'POST' | 'DELETE',
  request: Request,
  params: Promise<{ clinicId: string; resource: string; rest: string[] }>,
) {
  const { clinicId, resource, rest } = await params
  const path = [resource, ...rest].join('/')
  if (!isClinicRef(clinicId) || !writes[method].some((pattern) => pattern.test(path)))
    return Response.json(
      { error: 'Not found' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } },
    )
  return staffApiWrite(
    request,
    `/clinics/${clinicId}/${path}` as `/clinics/${string}/business/${string}`,
  )
}

type Context = { params: Promise<{ clinicId: string; resource: string; rest: string[] }> }
export async function GET(request: Request, { params }: Context) {
  const { clinicId, resource, rest } = await params
  const path = [resource, ...rest].join('/')
  if (!isClinicRef(clinicId) || !reads.some((pattern) => pattern.test(path)))
    return Response.json(
      { error: 'Not found' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } },
    )
  return staffApiGet(
    request,
    `/clinics/${clinicId}/${path}` as `/clinics/${string}/clients/${string}`,
  )
}
export async function PUT(request: Request, { params }: Context) {
  const { clinicId, resource, rest } = await params
  const path = [resource, ...rest].join('/')
  if (isClinicRef(clinicId) && videoPart.test(path))
    return staffApiChunkWrite(
      request,
      `/clinics/${clinicId}/${path}` as `/clinics/${string}/marketing/videos/${string}`,
    )
  return forward('PUT', request, Promise.resolve({ clinicId, resource, rest }))
}
export const POST = (request: Request, { params }: Context) => forward('POST', request, params)
export const DELETE = (request: Request, { params }: Context) => forward('DELETE', request, params)
