import { NextResponse } from 'next/server';
import { z } from 'zod';
import { hasPermission } from '@/domain/rbac';
import { getAuthenticatedUser } from '@/infrastructure/security/auth';
import {
  listTariffs,
  updateTariffConfig,
} from '@/infrastructure/repositories/parking-repository';

const updateTariffSchema = z.object({
  vehicleType: z.enum(['SEDAN', 'SUV', 'PICKUP', 'HATCHBACK', 'EV', 'MOTORCYCLE']),
  dayHourlyRate: z.number().min(0).max(500),
  nightHourlyRate: z.number().min(0).max(500),
  nightFlatCap: z.number().min(0).max(1000).nullable(),
  graceMinutes: z.number().int().min(0).max(120),
  billingIncrementMinutes: z.union([z.literal(1), z.literal(15), z.literal(30), z.literal(60)]),
  dayStartHour: z.number().int().min(0).max(23),
  nightStartHour: z.number().int().min(0).max(23),
});

export async function GET() {
  return NextResponse.json({ tariffs: listTariffs() });
}

export async function PUT(request: Request) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }
  if (!hasPermission(user.role, 'tariffs:manage')) {
    return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
  }

  try {
    const body = await request.json();
    const parsed = updateTariffSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'VALIDATION_ERROR', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const updated = updateTariffConfig(parsed.data.vehicleType, parsed.data, user.id);
    return NextResponse.json({ tariff: updated });
  } catch (err) {
    console.error('Tariff update error:', err);
    return NextResponse.json({ error: 'SERVER_ERROR' }, { status: 500 });
  }
}
