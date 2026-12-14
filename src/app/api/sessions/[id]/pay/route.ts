import { NextResponse } from 'next/server';
import { z } from 'zod';
import { hasPermission } from '@/domain/rbac';
import { getAuthenticatedUser } from '@/infrastructure/security/auth';
import {
  getSessionDetailById,
  processSessionPayment,
} from '@/infrastructure/repositories/parking-repository';

const paySchema = z.object({
  method: z.enum(['CASH', 'CARD', 'TRANSFER', 'QR_DIGITAL']),
  referenceCode: z.string().max(60).optional(),
  checkoutNow: z.boolean().default(true),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }

  const { id } = await context.params;
  const sessionId = Number(id);
  if (!Number.isInteger(sessionId) || sessionId <= 0) {
    return NextResponse.json({ error: 'INVALID_SESSION_ID' }, { status: 400 });
  }

  const existing = getSessionDetailById(sessionId);
  if (!existing) {
    return NextResponse.json({ error: 'SESSION_NOT_FOUND' }, { status: 404 });
  }

  const canPayAny = hasPermission(user.role, 'sessions:pay_any');
  const isOwner =
    existing.owner.userId === user.id ||
    (existing.owner.email !== null &&
      existing.owner.email.toLowerCase() === user.email.toLowerCase());

  if (!canPayAny && !(hasPermission(user.role, 'sessions:pay_own') && isOwner)) {
    return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
  }

  try {
    const body = await request.json();
    const parsed = paySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'VALIDATION_ERROR', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    // Customers pay digitally (card/transfer/QR) and leave session as PAID pending physical exit gate verification
    const effectiveMethod = !canPayAny && parsed.data.method === 'CASH' ? 'QR_DIGITAL' : parsed.data.method;
    const effectiveCheckoutNow = canPayAny ? parsed.data.checkoutNow : false;

    const updated = processSessionPayment({
      sessionId,
      method: effectiveMethod,
      referenceCode: parsed.data.referenceCode,
      checkoutNow: effectiveCheckoutNow,
      actorId: user.id,
    });

    return NextResponse.json({ session: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'SERVER_ERROR';
    const statusMap: Record<string, number> = {
      SESSION_NOT_FOUND: 404,
      SESSION_ALREADY_CLOSED: 409,
      SESSION_ALREADY_PAID: 409,
      NO_ACTIVE_SHIFT: 409,
    };
    return NextResponse.json({ error: msg }, { status: statusMap[msg] ?? 500 });
  }
}
