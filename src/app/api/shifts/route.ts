import { NextResponse } from 'next/server';
import { z } from 'zod';
import { hasPermission } from '@/domain/rbac';
import { getAuthenticatedUser } from '@/infrastructure/security/auth';
import {
  closeAndOpenShift,
  getActiveShift,
  listShifts,
} from '@/infrastructure/repositories';

const switchShiftSchema = z.object({
  nextShiftType: z.enum(['DAY', 'NIGHT']),
  closingCash: z.number().min(0).optional(),
  openingCash: z.number().min(0).default(100),
  handoverNotes: z.string().max(400).optional(),
});

export async function GET() {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }
  if (!hasPermission(user.role, 'shifts:read')) {
    return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
  }
  const [activeShift, shifts] = await Promise.all([getActiveShift(), listShifts(20)]);
  return NextResponse.json({ activeShift, shifts });
}

export async function POST(request: Request) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }
  if (!hasPermission(user.role, 'shifts:manage')) {
    return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
  }

  try {
    const body = await request.json();
    const parsed = switchShiftSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'VALIDATION_ERROR', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const shift = await closeAndOpenShift({
      nextShiftType: parsed.data.nextShiftType,
      operatorId: user.id,
      closingCash: parsed.data.closingCash,
      openingCash: parsed.data.openingCash,
      handoverNotes: parsed.data.handoverNotes,
      actorId: user.id,
    });
    return NextResponse.json({ shift }, { status: 201 });
  } catch (err) {
    console.error('Shift error:', err);
    return NextResponse.json({ error: 'SERVER_ERROR' }, { status: 500 });
  }
}
