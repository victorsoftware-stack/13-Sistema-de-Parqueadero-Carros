import { NextResponse } from 'next/server';
import { z } from 'zod';
import { hasPermission } from '@/domain/rbac';
import { getAuthenticatedUser } from '@/infrastructure/security/auth';
import { checkInVehicle, listSessions } from '@/infrastructure/repositories';

const checkInSchema = z.object({
  plate: z.string().min(4).max(16),
  brand: z.string().min(2).max(40),
  model: z.string().min(1).max(50),
  color: z.string().min(2).max(30),
  vehicleType: z.enum(['SEDAN', 'SUV', 'PICKUP', 'HATCHBACK', 'EV', 'MOTORCYCLE']),
  photoUrl: z.string().min(5).max(600),
  ownerFullName: z.string().min(3).max(80),
  ownerDocumentId: z.string().min(4).max(30),
  ownerPhone: z.string().min(6).max(30),
  ownerEmail: z.string().email().optional().or(z.literal('')),
  spotId: z.number().int().positive(),
  notes: z.string().max(300).optional(),
  inspectionChecklist: z.array(z.string().max(40)).max(12).optional(),
});

export async function GET(request: Request) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const query = searchParams.get('q') ?? undefined;
  const statusParam = searchParams.get('status');
  const shiftParam = searchParams.get('shift');

  const isStaff = hasPermission(user.role, 'sessions:read_all');
  const sessions = await listSessions({
    activeOnly: statusParam === 'active',
    historyOnly: statusParam === 'history',
    shiftType: shiftParam === 'DAY' || shiftParam === 'NIGHT' ? shiftParam : undefined,
    query,
    ownerUserId: isStaff ? undefined : user.id,
    ownerEmail: isStaff ? undefined : user.email,
  });

  return NextResponse.json({ sessions });
}

export async function POST(request: Request) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }
  if (!hasPermission(user.role, 'sessions:checkin')) {
    return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
  }

  try {
    const body = await request.json();
    const parsed = checkInSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'VALIDATION_ERROR', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const session = await checkInVehicle({
      ...parsed.data,
      ownerEmail: parsed.data.ownerEmail || undefined,
      inspectionChecklist: parsed.data.inspectionChecklist ?? [],
      actorId: user.id,
    });
    return NextResponse.json({ session }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'SERVER_ERROR';
    const statusMap: Record<string, number> = {
      INVALID_PLATE: 400,
      NO_ACTIVE_SHIFT: 409,
      SPOT_NOT_FOUND: 404,
      SPOT_NOT_AVAILABLE: 409,
      VEHICLE_ALREADY_PARKED: 409,
    };
    return NextResponse.json({ error: msg }, { status: statusMap[msg] ?? 500 });
  }
}
