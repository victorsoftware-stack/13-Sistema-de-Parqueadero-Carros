import { NextResponse } from 'next/server';
import { lookupSessionsByPlate } from '@/infrastructure/repositories';
import { checkRateLimit, getClientIp } from '@/infrastructure/security/rate-limit';

export async function GET(request: Request) {
  const ip = getClientIp(request);
  const rl = checkRateLimit(`lookup:${ip}`, 30, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: 'TOO_MANY_REQUESTS' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } }
    );
  }

  const { searchParams } = new URL(request.url);
  const plate = searchParams.get('plate') ?? '';
  if (plate.trim().length < 3) {
    return NextResponse.json({ error: 'PLATE_TOO_SHORT' }, { status: 400 });
  }

  try {
    const sessions = await lookupSessionsByPlate(plate);
    const active = sessions.find((s) => s.status === 'PARKED' || s.status === 'PAID') ?? null;

    if (!active) {
      return NextResponse.json({ found: false, session: null });
    }

    const maskedName = active.owner.fullName
      .split(' ')
      .map((part, idx) => (idx === 0 ? part : `${part[0] ?? ''}.`))
      .join(' ');

    return NextResponse.json({
      found: true,
      session: {
        ticketCode: active.ticketCode,
        status: active.status,
        entryTime: active.entryTime,
        entryShiftType: active.entryShiftType,
        entryPhotoUrl: active.entryPhotoUrl,
        spot: active.spot,
        vehicle: active.vehicle,
        ownerLabel: maskedName,
        liveQuote: active.liveQuote,
        payment: active.payment
          ? {
              receiptNumber: active.payment.receiptNumber,
              amount: active.payment.amount,
              method: active.payment.method,
              paidAt: active.payment.paidAt,
            }
          : null,
      },
    });
  } catch (err) {
    console.error('Lookup error:', err);
    return NextResponse.json({ error: 'SERVER_ERROR' }, { status: 500 });
  }
}
