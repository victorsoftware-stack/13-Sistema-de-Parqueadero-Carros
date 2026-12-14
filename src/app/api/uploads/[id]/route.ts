import { NextResponse } from 'next/server';
import { getDb } from '@/infrastructure/db/sqlite';

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    if (!/^[a-zA-Z0-9._-]+$/.test(id)) {
      return NextResponse.json({ error: 'INVALID_ID' }, { status: 400 });
    }

    const db = getDb();
    const row = db
      .prepare('SELECT mime_type, data FROM uploaded_photos WHERE id = ?')
      .get(id) as { mime_type: string; data: Uint8Array } | undefined;

    if (!row) {
      return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });
    }

    return new NextResponse(Buffer.from(row.data), {
      status: 200,
      headers: {
        'Content-Type': row.mime_type,
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    });
  } catch (err) {
    console.error('Read upload error:', err);
    return NextResponse.json({ error: 'SERVER_ERROR' }, { status: 500 });
  }
}
