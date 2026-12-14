import { NextResponse } from 'next/server';
import { z } from 'zod';
import { hasPermission } from '@/domain/rbac';
import { getAuthenticatedUser } from '@/infrastructure/security/auth';
import {
  createParkingSpot,
  updateSpotStatus,
} from '@/infrastructure/repositories';

const patchSpotSchema = z.object({
  spotId: z.number().int().positive(),
  status: z.enum(['AVAILABLE', 'RESERVED', 'MAINTENANCE']),
  notes: z.string().max(200).nullable().optional(),
});

const createSpotSchema = z.object({
  code: z.string().min(2).max(10),
  zone: z.enum(['A', 'B', 'C']),
  floorLevel: z.number().int().min(1).max(10),
  spotType: z.enum(['STANDARD', 'COVERED', 'EV', 'VIP', 'ACCESSIBLE']),
  notes: z.string().max(200).optional(),
});

export async function PATCH(request: Request) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }
  if (!hasPermission(user.role, 'spots:manage') && user.role !== 'OPERATOR') {
    return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
  }

  try {
    const body = await request.json();
    const parsed = patchSpotSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'VALIDATION_ERROR' }, { status: 400 });
    }
    await updateSpotStatus(parsed.data.spotId, parsed.data.status, parsed.data.notes ?? null, user.id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'SERVER_ERROR';
    return NextResponse.json({ error: msg }, { status: msg === 'SPOT_CURRENTLY_OCCUPIED' ? 409 : 500 });
  }
}

export async function POST(request: Request) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }
  if (!hasPermission(user.role, 'spots:manage')) {
    return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
  }

  try {
    const body = await request.json();
    const parsed = createSpotSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'VALIDATION_ERROR' }, { status: 400 });
    }
    const id = await createParkingSpot({ ...parsed.data, actorId: user.id });
    return NextResponse.json({ id }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'SERVER_ERROR';
    return NextResponse.json(
      { error: msg },
      { status: msg.includes('UNIQUE') || msg.includes('duplicate key') ? 409 : 500 }
    );
  }
}
