import { NextResponse } from 'next/server';
import { lookupSessionsByPlate } from '@/infrastructure/repositories/parking-repository';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const plate = searchParams.get('plate') ?? '';
  if (plate.trim().length < 3) {
    return NextResponse.json({ error: 'PLATE_TOO_SHORT' }, { status: 400 });
  }

  const sessions = lookupSessionsByPlate(plate);
  const active = sessions.find((s) => s.status === 'PARKED' || s.status === 'PAID') ?? null;

  if (!active) {
    return NextResponse.json({ found: false, session: null });
  }

  // Mask owner personal contact details on public lookup for privacy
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
}
