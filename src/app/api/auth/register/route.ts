import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createUserRecord } from '@/infrastructure/repositories';
import { createSessionToken, hashPassword, setSessionCookie } from '@/infrastructure/security/auth';
import { checkRateLimit, getClientIp } from '@/infrastructure/security/rate-limit';

const registerSchema = z.object({
  fullName: z.string().min(3).max(80),
  documentId: z.string().min(4).max(30),
  phone: z.string().min(6).max(30),
  email: z.string().email(),
  password: z.string().min(6).max(64),
  preferredLocale: z.enum(['es', 'en']).default('es'),
});

export async function POST(request: Request) {
  const ip = getClientIp(request);
  const rl = checkRateLimit(`register:${ip}`, 8, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: 'TOO_MANY_REQUESTS' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } }
    );
  }

  try {
    const body = await request.json();
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'VALIDATION_ERROR', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const user = await createUserRecord({
      email: parsed.data.email,
      passwordHash: hashPassword(parsed.data.password),
      fullName: parsed.data.fullName,
      phone: parsed.data.phone,
      documentId: parsed.data.documentId,
      role: 'CUSTOMER',
      preferredLocale: parsed.data.preferredLocale,
      actorId: null,
    });

    const token = createSessionToken({ id: user.id, role: user.role, email: user.email });
    await setSessionCookie(token);

    return NextResponse.json({ user }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'SERVER_ERROR';
    if (msg.includes('UNIQUE') || msg.includes('duplicate key')) {
      return NextResponse.json({ error: 'ACCOUNT_ALREADY_EXISTS' }, { status: 409 });
    }
    console.error('Register error:', err);
    return NextResponse.json({ error: 'SERVER_ERROR' }, { status: 500 });
  }
}
