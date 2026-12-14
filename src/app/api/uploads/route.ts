import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { put } from '@vercel/blob';
import { hasPermission } from '@/domain/rbac';
import { getAuthenticatedUser } from '@/infrastructure/security/auth';
import { getDb } from '@/infrastructure/db/sqlite';

const ALLOWED_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const MAX_BYTES = 4 * 1024 * 1024; // 4 MB (within Vercel 4.5 MB body limit)

export async function POST(request: Request) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }
  if (!hasPermission(user.role, 'sessions:checkin')) {
    return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
  }

  try {
    const formData = await request.formData();
    const file = formData.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'FILE_REQUIRED' }, { status: 400 });
    }

    const ext = ALLOWED_TYPES[file.type];
    if (!ext) {
      return NextResponse.json({ error: 'UNSUPPORTED_IMAGE_TYPE' }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: 'FILE_TOO_LARGE' }, { status: 400 });
    }

    const id = `car-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${ext}`;
    const buffer = Buffer.from(await file.arrayBuffer());

    // Permanent Vercel Blob CDN storage when provisioned
    if (process.env.BLOB_READ_WRITE_TOKEN) {
      const blob = await put(`cars/${id}`, buffer, {
        access: 'public',
        contentType: file.type,
        addRandomSuffix: false,
      });
      return NextResponse.json({ url: blob.url, storage: 'vercel-blob' }, { status: 201 });
    }

    // Local SQLite fallback when running offline without Blob token
    const db = getDb();
    db.prepare(`
      INSERT INTO uploaded_photos (id, mime_type, data, created_at)
      VALUES (?, ?, ?, ?)
    `).run(id, file.type, new Uint8Array(buffer), new Date().toISOString());

    return NextResponse.json({ url: `/api/uploads/${id}`, storage: 'sqlite' }, { status: 201 });
  } catch (err) {
    console.error('Upload error:', err);
    return NextResponse.json({ error: 'UPLOAD_FAILED' }, { status: 500 });
  }
}
