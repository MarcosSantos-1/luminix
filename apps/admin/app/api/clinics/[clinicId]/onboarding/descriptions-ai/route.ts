import { isClinicRef } from '@/lib/clinic-ref'
import { staffApiAiWrite } from '@/lib/staff-api-proxy'

// Short model call; the descriptions of up to 40 services.
export const maxDuration = 90

export async function POST(
  request: Request,
  { params }: { params: Promise<{ clinicId: string }> },
) {
  const { clinicId } = await params
  if (!isClinicRef(clinicId))
    return Response.json(
      { error: 'Not found' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } },
    )
  return staffApiAiWrite(request, `/clinics/${clinicId}/onboarding/descriptions-ai`)
}
