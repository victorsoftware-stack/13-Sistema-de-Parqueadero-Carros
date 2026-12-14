import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getAuthenticatedUser } from '@/infrastructure/security/auth';
import { updateUserLocale } from '@/infrastructure/repositories/parking-repository';

export async function GET() {
  const user = await getAuthenticatedUser();
  return NextResponse.json({ user });
}

const patchSchema = z.object({
  preferredLocale: z.enum(['es', 'en']),
});

export async function PATCH(request: Request) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }
  const body = await request.json();
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'INVALID_LOCALE' }, { status: 400 });
  }
  updateUserLocale(user.id, parsed.data.preferredLocale);
  return NextResponse.json({ ok: true, preferredLocale: parsed.data.preferredLocale });
}
