import type { PoolClient } from 'pg';
import type {
  AuditLogEntry,
  DashboardMetrics,
  DashboardSnapshot,
  Locale,
  ParkingSessionDetail,
  ParkingSpot,
  PaymentMethod,
  PaymentRecord,
  PublicUser,
  Role,
  SessionStatus,
  ShiftRecord,
  ShiftType,
  SpotStatus,
  SpotType,
  TariffConfig,
  UserRecord,
  VehicleType,
} from '../../domain/types.ts';
import { calculateParkingFee, normalizePlate } from '../../domain/tariff-engine.ts';
import { ensurePgReady } from '../db/postgres.ts';

function toIso(val: unknown): string {
  if (val instanceof Date) return val.toISOString();
  return String(val ?? new Date().toISOString());
}

function mapUser(r: Record<string, unknown>): UserRecord {
  return {
    id: Number(r.id),
    email: String(r.email),
    passwordHash: String(r.password_hash),
    fullName: String(r.full_name),
    phone: String(r.phone),
    documentId: String(r.document_id),
    role: r.role as Role,
    preferredLocale: (r.preferred_locale as Locale) || 'es',
    isActive: Boolean(r.is_active),
    createdAt: toIso(r.created_at),
    updatedAt: toIso(r.updated_at),
  };
}

function toPublicUser(u: UserRecord): PublicUser {
  const { passwordHash: _ignored, ...rest } = u;
  return rest;
}

export async function pgGetUserRecordByEmail(email: string): Promise<UserRecord | null> {
  const pool = await ensurePgReady();
  const { rows } = await pool.query('SELECT * FROM users WHERE lower(email) = lower($1) LIMIT 1', [
    email.trim(),
  ]);
  return rows[0] ? mapUser(rows[0]) : null;
}

export async function pgGetUserById(id: number): Promise<PublicUser | null> {
  const pool = await ensurePgReady();
  const { rows } = await pool.query('SELECT * FROM users WHERE id = $1 LIMIT 1', [id]);
  return rows[0] ? toPublicUser(mapUser(rows[0])) : null;
}

export async function pgListUsers(): Promise<PublicUser[]> {
  const pool = await ensurePgReady();
  const { rows } = await pool.query('SELECT * FROM users ORDER BY role ASC, full_name ASC');
  return rows.map((r) => toPublicUser(mapUser(r)));
}

export async function pgCreateUserRecord(input: {
  email: string;
  passwordHash: string;
  fullName: string;
  phone: string;
  documentId: string;
  role: Role;
  preferredLocale: Locale;
  actorId: number | null;
}): Promise<PublicUser> {
  const pool = await ensurePgReady();
  const client = await pool.connect();
  const nowIso = new Date().toISOString();
  const cleanEmail = input.email.trim().toLowerCase();
  const cleanDoc = input.documentId.trim().toUpperCase();

  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `INSERT INTO users (email, password_hash, full_name, phone, document_id, role, preferred_locale, is_active, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,true,$8,$9) RETURNING *`,
      [cleanEmail, input.passwordHash, input.fullName.trim(), input.phone.trim(), cleanDoc, input.role, input.preferredLocale, nowIso, nowIso]
    );
    const created = toPublicUser(mapUser(rows[0]));

    // Auto-link any existing vehicle_owners with matching email or document_id
    if (input.role === 'CUSTOMER') {
      await client.query(
        `UPDATE vehicle_owners SET user_id = $1, updated_at = $2
         WHERE user_id IS NULL AND (document_id = $3 OR lower(email) = lower($4))`,
        [created.id, nowIso, cleanDoc, cleanEmail]
      );
    }

    await pgLogAuditClient(client, input.actorId ?? created.id, input.actorId ? 'USER_CREATED' : 'CUSTOMER_REGISTERED', 'USER', String(created.id), {
      email: cleanEmail,
      role: input.role,
    });
    await client.query('COMMIT');
    return created;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function pgToggleUserActive(
  userId: number,
  isActive: boolean,
  actorId: number
): Promise<PublicUser> {
  const pool = await ensurePgReady();
  const { rows } = await pool.query(
    'UPDATE users SET is_active = $1, updated_at = NOW() WHERE id = $2 RETURNING *',
    [isActive, userId]
  );
  if (!rows[0]) throw new Error('User not found');
  await pgLogAudit(actorId, isActive ? 'USER_ACTIVATED' : 'USER_DEACTIVATED', 'USER', String(userId), {});
  return toPublicUser(mapUser(rows[0]));
}

export async function pgUpdateUserLocale(userId: number, locale: Locale): Promise<void> {
  const pool = await ensurePgReady();
  await pool.query('UPDATE users SET preferred_locale = $1, updated_at = NOW() WHERE id = $2', [
    locale,
    userId,
  ]);
}

// ---------- TARIFFS ----------

function mapTariff(r: Record<string, unknown>): TariffConfig {
  return {
    id: Number(r.id),
    vehicleType: r.vehicle_type as VehicleType,
    dayHourlyRate: Number(r.day_hourly_rate),
    nightHourlyRate: Number(r.night_hourly_rate),
    nightFlatCap: r.night_flat_cap !== null && r.night_flat_cap !== undefined ? Number(r.night_flat_cap) : null,
    graceMinutes: Number(r.grace_minutes),
    billingIncrementMinutes: Number(r.billing_increment_minutes),
    dayStartHour: Number(r.day_start_hour),
    nightStartHour: Number(r.night_start_hour),
    currencyCode: String(r.currency_code || 'USD'),
    updatedAt: toIso(r.updated_at),
  };
}

export async function pgListTariffs(): Promise<TariffConfig[]> {
  const pool = await ensurePgReady();
  const { rows } = await pool.query('SELECT * FROM tariff_configs ORDER BY id ASC');
  return rows.map(mapTariff);
}

export async function pgUpdateTariffConfig(
  vehicleType: VehicleType,
  patch: {
    dayHourlyRate: number;
    nightHourlyRate: number;
    nightFlatCap: number | null;
    graceMinutes: number;
    billingIncrementMinutes: number;
    dayStartHour: number;
    nightStartHour: number;
  },
  actorId: number
): Promise<TariffConfig> {
  const pool = await ensurePgReady();
  const { rows } = await pool.query(
    `UPDATE tariff_configs
     SET day_hourly_rate = $1,
         night_hourly_rate = $2,
         night_flat_cap = $3,
         grace_minutes = $4,
         billing_increment_minutes = $5,
         day_start_hour = $6,
         night_start_hour = $7,
         updated_by = $8,
         updated_at = NOW()
     WHERE vehicle_type = $9
     RETURNING *`,
    [
      patch.dayHourlyRate,
      patch.nightHourlyRate,
      patch.nightFlatCap,
      patch.graceMinutes,
      patch.billingIncrementMinutes,
      patch.dayStartHour,
      patch.nightStartHour,
      actorId,
      vehicleType,
    ]
  );
  if (!rows[0]) throw new Error('Tariff not found');
  await pgLogAudit(actorId, 'TARIFF_UPDATED', 'TARIFF', vehicleType, patch);
  return mapTariff(rows[0]);
}

// ---------- SHIFTS ----------

const PG_SHIFT_SELECT = `
  SELECT
    s.id,
    s.shift_type,
    s.operator_id,
    u.full_name AS operator_name,
    u.email AS operator_email,
    s.opened_at,
    s.closed_at,
    s.opening_cash,
    s.closing_cash,
    s.expected_cash,
    s.status,
    s.handover_notes,
    COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.shift_id = s.id AND p.payment_status = 'COMPLETED'), 0) AS payments_total,
    COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.shift_id = s.id AND p.payment_status = 'COMPLETED' AND p.method = 'CASH'), 0) AS cash_payments_total,
    COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.shift_id = s.id AND p.payment_status = 'COMPLETED' AND p.method != 'CASH'), 0) AS digital_payments_total,
    (SELECT COUNT(*) FROM parking_sessions ps WHERE ps.entry_shift_id = s.id) AS check_ins_count,
    (SELECT COUNT(*) FROM parking_sessions ps WHERE ps.exit_shift_id = s.id) AS check_outs_count
  FROM shifts s
  JOIN users u ON u.id = s.operator_id
`;

function mapShift(r: Record<string, unknown>): ShiftRecord {
  const openingCash = Number(r.opening_cash);
  const cashTotal = Number(r.cash_payments_total);
  return {
    id: Number(r.id),
    shiftType: r.shift_type as ShiftType,
    operatorId: Number(r.operator_id),
    operatorName: String(r.operator_name),
    operatorEmail: String(r.operator_email),
    openedAt: toIso(r.opened_at),
    closedAt: r.closed_at ? toIso(r.closed_at) : null,
    openingCash,
    closingCash: r.closing_cash !== null && r.closing_cash !== undefined ? Number(r.closing_cash) : null,
    expectedCash: Math.round((openingCash + cashTotal) * 100) / 100,
    status: r.status as 'OPEN' | 'CLOSED',
    handoverNotes: r.handover_notes ? String(r.handover_notes) : null,
    paymentsTotal: Math.round(Number(r.payments_total) * 100) / 100,
    cashPaymentsTotal: Math.round(cashTotal * 100) / 100,
    digitalPaymentsTotal: Math.round(Number(r.digital_payments_total) * 100) / 100,
    checkInsCount: Number(r.check_ins_count),
    checkOutsCount: Number(r.check_outs_count),
  };
}

export async function pgGetActiveShift(): Promise<ShiftRecord | null> {
  const pool = await ensurePgReady();
  const { rows } = await pool.query(
    `${PG_SHIFT_SELECT} WHERE s.status = 'OPEN' ORDER BY s.id DESC LIMIT 1`
  );
  return rows[0] ? mapShift(rows[0]) : null;
}

export async function pgListShifts(limit = 20): Promise<ShiftRecord[]> {
  const pool = await ensurePgReady();
  const { rows } = await pool.query(`${PG_SHIFT_SELECT} ORDER BY s.id DESC LIMIT $1`, [limit]);
  return rows.map(mapShift);
}

export async function pgCloseAndOpenShift(input: {
  nextShiftType: ShiftType;
  operatorId: number;
  closingCash?: number;
  openingCash: number;
  handoverNotes?: string;
  actorId: number;
}): Promise<ShiftRecord> {
  const pool = await ensurePgReady();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const activeRes = await client.query<{ id: string; opening_cash: string }>(
      "SELECT id, opening_cash FROM shifts WHERE status = 'OPEN' FOR UPDATE"
    );
    const active = activeRes.rows[0];
    if (active) {
      const cashRes = await client.query<{ total: string }>(
        "SELECT COALESCE(SUM(amount), 0) AS total FROM payments WHERE shift_id = $1 AND method = 'CASH' AND payment_status = 'COMPLETED'",
        [active.id]
      );
      const expectedCash =
        Math.round((Number(active.opening_cash) + Number(cashRes.rows[0].total)) * 100) / 100;
      const declaredCash = input.closingCash !== undefined ? input.closingCash : expectedCash;

      await client.query(
        `UPDATE shifts
         SET status = 'CLOSED', closed_at = NOW(), closing_cash = $1, expected_cash = $2,
             handover_notes = COALESCE($3, handover_notes)
         WHERE id = $4`,
        [declaredCash, expectedCash, input.handoverNotes?.trim() || null, active.id]
      );
      await pgLogAuditClient(client, input.actorId, 'SHIFT_CLOSED', 'SHIFT', String(active.id), {
        declaredCash,
        expectedCash,
      });
    }

    const newRes = await client.query<{ id: string }>(
      `INSERT INTO shifts (shift_type, operator_id, opened_at, opening_cash, expected_cash, status, handover_notes)
       VALUES ($1,$2,NOW(),$3,$3,'OPEN',$4) RETURNING id`,
      [input.nextShiftType, input.operatorId, input.openingCash, input.handoverNotes?.trim() || null]
    );

    await pgLogAuditClient(client, input.actorId, 'SHIFT_OPENED', 'SHIFT', String(newRes.rows[0].id), {
      shiftType: input.nextShiftType,
      openingCash: input.openingCash,
    });
    await client.query('COMMIT');

    const created = await pgGetActiveShift();
    if (!created) throw new Error('Failed to load opened shift');
    return created;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// ---------- SPOTS ----------

export async function pgListSpots(activeSessions: ParkingSessionDetail[]): Promise<ParkingSpot[]> {
  const pool = await ensurePgReady();
  const { rows } = await pool.query('SELECT * FROM parking_spots ORDER BY zone ASC, code ASC');
  const sessionBySpotId = new Map<number, ParkingSessionDetail>();
  for (const s of activeSessions) sessionBySpotId.set(s.spot.id, s);

  return rows.map((r) => {
    const id = Number(r.id);
    const sess = sessionBySpotId.get(id);
    return {
      id,
      code: String(r.code),
      zone: r.zone as 'A' | 'B' | 'C',
      zoneLabelEs: String(r.zone_label_es),
      zoneLabelEn: String(r.zone_label_en),
      floorLevel: Number(r.floor_level),
      spotType: r.spot_type as SpotType,
      status: sess ? 'OCCUPIED' : (r.status as SpotStatus),
      notes: r.notes ? String(r.notes) : null,
      activeSession: sess
        ? {
            sessionId: sess.id,
            ticketCode: sess.ticketCode,
            plate: sess.vehicle.plate,
            brand: sess.vehicle.brand,
            model: sess.vehicle.model,
            color: sess.vehicle.color,
            vehicleType: sess.vehicle.vehicleType,
            ownerName: sess.owner.fullName,
            ownerPhone: sess.owner.phone,
            ownerDocumentId: sess.owner.documentId,
            entryPhotoUrl: sess.entryPhotoUrl,
            entryTime: sess.entryTime,
            entryShiftType: sess.entryShiftType,
            status: sess.status,
            estimatedTotal: sess.status === 'PAID' ? sess.totalAmount : sess.liveQuote.totalAmount,
          }
        : null,
    };
  });
}

export async function pgUpdateSpotStatus(
  spotId: number,
  status: 'AVAILABLE' | 'RESERVED' | 'MAINTENANCE',
  notes: string | null,
  actorId: number
): Promise<void> {
  const pool = await ensurePgReady();
  const active = await pool.query(
    "SELECT id FROM parking_sessions WHERE spot_id = $1 AND status IN ('PARKED', 'PAID') LIMIT 1",
    [spotId]
  );
  if (active.rows.length > 0) throw new Error('SPOT_CURRENTLY_OCCUPIED');
  await pool.query(
    'UPDATE parking_spots SET status = $1, notes = $2, updated_at = NOW() WHERE id = $3',
    [status, notes, spotId]
  );
  await pgLogAudit(actorId, 'SPOT_UPDATED', 'SPOT', String(spotId), { status, notes });
}

export async function pgCreateParkingSpot(input: {
  code: string;
  zone: 'A' | 'B' | 'C';
  floorLevel: number;
  spotType: SpotType;
  notes?: string;
  actorId: number;
}): Promise<number> {
  const pool = await ensurePgReady();
  const zoneLabels: Record<'A' | 'B' | 'C', { es: string; en: string }> = {
    A: { es: 'Zona A · Cubierta', en: 'Zone A · Covered' },
    B: { es: 'Zona B · Estándar', en: 'Zone B · Standard' },
    C: { es: 'Zona C · Eléctricos / P2', en: 'Zone C · EV & Level 2' },
  };
  const cleanCode = input.code.trim().toUpperCase();
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO parking_spots (code, zone, zone_label_es, zone_label_en, floor_level, spot_type, status, notes)
     VALUES ($1,$2,$3,$4,$5,$6,'AVAILABLE',$7) RETURNING id`,
    [cleanCode, input.zone, zoneLabels[input.zone].es, zoneLabels[input.zone].en, input.floorLevel, input.spotType, input.notes?.trim() || null]
  );
  const id = Number(rows[0].id);
  await pgLogAudit(input.actorId, 'SPOT_CREATED', 'SPOT', String(id), { code: cleanCode, zone: input.zone });
  return id;
}

// ---------- SESSIONS ----------

const PG_SESSION_JOIN = `
  SELECT
    ps.id,
    ps.ticket_code,
    ps.status,
    ps.entry_time,
    ps.exit_time,
    ps.entry_shift_id,
    ps.exit_shift_id,
    ps.entry_shift_type,
    ps.entry_photo_url,
    ps.day_minutes,
    ps.night_minutes,
    ps.day_amount,
    ps.night_amount,
    ps.total_amount,
    ps.notes,
    ps.inspection_checklist,
    u_in.full_name AS checked_in_by_name,
    u_out.full_name AS checked_out_by_name,
    sp.id AS spot_id,
    sp.code AS spot_code,
    sp.zone AS spot_zone,
    sp.zone_label_es AS spot_zone_es,
    sp.zone_label_en AS spot_zone_en,
    sp.floor_level AS spot_floor,
    sp.spot_type AS spot_type,
    v.id AS vehicle_id,
    v.plate,
    v.brand,
    v.model,
    v.color,
    v.vehicle_type,
    v.image_url AS vehicle_image_url,
    o.id AS owner_id,
    o.user_id AS owner_user_id,
    o.full_name AS owner_name,
    o.document_id AS owner_doc,
    o.phone AS owner_phone,
    o.email AS owner_email
  FROM parking_sessions ps
  JOIN parking_spots sp ON sp.id = ps.spot_id
  JOIN vehicles v ON v.id = ps.vehicle_id
  JOIN vehicle_owners o ON o.id = v.owner_id
  JOIN users u_in ON u_in.id = ps.checked_in_by
  LEFT JOIN users u_out ON u_out.id = ps.checked_out_by
`;

async function hydratePgSessions(rows: Record<string, unknown>[]): Promise<ParkingSessionDetail[]> {
  if (rows.length === 0) return [];
  const pool = await ensurePgReady();
  const tariffs = await pgListTariffs();
  const tariffMap = new Map(tariffs.map((t) => [t.vehicleType, t]));
  const now = new Date();

  const ids = rows.map((r) => Number(r.id));
  const payRes = await pool.query(
    `SELECT p.*, u.full_name AS processed_by_name
     FROM payments p
     LEFT JOIN users u ON u.id = p.processed_by
     WHERE p.session_id = ANY($1::bigint[])
     ORDER BY p.id DESC`,
    [ids]
  );

  const payBySession = new Map<number, PaymentRecord>();
  for (const pr of payRes.rows) {
    const sid = Number(pr.session_id);
    if (!payBySession.has(sid)) {
      payBySession.set(sid, {
        id: Number(pr.id),
        receiptNumber: String(pr.receipt_number),
        sessionId: sid,
        shiftId: Number(pr.shift_id),
        processedBy: pr.processed_by ? Number(pr.processed_by) : null,
        processedByName: pr.processed_by_name ? String(pr.processed_by_name) : null,
        amount: Number(pr.amount),
        currencyCode: String(pr.currency_code || 'USD'),
        method: pr.method as PaymentMethod,
        paymentStatus: pr.payment_status as 'COMPLETED' | 'REFUNDED',
        paidAt: toIso(pr.paid_at),
        referenceCode: pr.reference_code ? String(pr.reference_code) : null,
      });
    }
  }

  return rows.map((r) => {
    const vehicleType = r.vehicle_type as VehicleType;
    const tariff = tariffMap.get(vehicleType) ?? tariffs[0];
    const entryIso = toIso(r.entry_time);
    const exitIso = r.exit_time ? toIso(r.exit_time) : null;
    const liveQuote = calculateParkingFee(
      new Date(entryIso),
      exitIso ? new Date(exitIso) : now,
      tariff
    );
    const status = r.status as SessionStatus;
    const id = Number(r.id);

    const checklistRaw = r.inspection_checklist;
    const inspectionChecklist = Array.isArray(checklistRaw)
      ? checklistRaw.map(String)
      : typeof checklistRaw === 'string'
      ? (() => {
          try {
            const parsed = JSON.parse(checklistRaw);
            return Array.isArray(parsed) ? parsed.map(String) : [];
          } catch {
            return [];
          }
        })()
      : [];

    return {
      id,
      ticketCode: String(r.ticket_code),
      status,
      entryTime: entryIso,
      exitTime: exitIso,
      entryShiftId: Number(r.entry_shift_id),
      exitShiftId: r.exit_shift_id ? Number(r.exit_shift_id) : null,
      entryShiftType: r.entry_shift_type as ShiftType,
      entryPhotoUrl: String(r.entry_photo_url),
      dayMinutes: status === 'PARKED' ? liveQuote.dayMinutes : Number(r.day_minutes),
      nightMinutes: status === 'PARKED' ? liveQuote.nightMinutes : Number(r.night_minutes),
      dayAmount: status === 'PARKED' ? liveQuote.dayAmount : Number(r.day_amount),
      nightAmount: status === 'PARKED' ? liveQuote.nightAmount : Number(r.night_amount),
      totalAmount: status === 'PARKED' ? liveQuote.totalAmount : Number(r.total_amount),
      notes: r.notes ? String(r.notes) : null,
      inspectionChecklist,
      checkedInByName: String(r.checked_in_by_name),
      checkedOutByName: r.checked_out_by_name ? String(r.checked_out_by_name) : null,
      spot: {
        id: Number(r.spot_id),
        code: String(r.spot_code),
        zone: r.spot_zone as 'A' | 'B' | 'C',
        zoneLabelEs: String(r.spot_zone_es),
        zoneLabelEn: String(r.spot_zone_en),
        floorLevel: Number(r.spot_floor),
        spotType: r.spot_type as SpotType,
      },
      vehicle: {
        id: Number(r.vehicle_id),
        plate: String(r.plate),
        brand: String(r.brand),
        model: String(r.model),
        color: String(r.color),
        vehicleType,
        imageUrl: String(r.vehicle_image_url),
      },
      owner: {
        id: Number(r.owner_id),
        userId: r.owner_user_id ? Number(r.owner_user_id) : null,
        fullName: String(r.owner_name),
        documentId: String(r.owner_doc),
        phone: String(r.owner_phone),
        email: r.owner_email ? String(r.owner_email) : null,
      },
      payment: payBySession.get(id) ?? null,
      liveQuote,
    };
  });
}

export async function pgGetSessionDetailById(sessionId: number): Promise<ParkingSessionDetail | null> {
  const pool = await ensurePgReady();
  const { rows } = await pool.query(`${PG_SESSION_JOIN} WHERE ps.id = $1`, [sessionId]);
  if (!rows[0]) return null;
  return (await hydratePgSessions([rows[0]]))[0];
}

export async function pgLookupSessionsByPlate(plateRaw: string): Promise<ParkingSessionDetail[]> {
  const plate = normalizePlate(plateRaw);
  if (!plate) return [];
  const pool = await ensurePgReady();
  const { rows } = await pool.query(
    `${PG_SESSION_JOIN} WHERE v.plate = $1 ORDER BY ps.entry_time DESC LIMIT 5`,
    [plate]
  );
  return hydratePgSessions(rows);
}

export async function pgLookupSessionByQrOrCode(rawCode: string): Promise<ParkingSessionDetail | null> {
  const trimmed = rawCode.trim();
  if (!trimmed) return null;
  // QR payload format: REC-2026-0105|BMW-770|11.38 OR direct ticket/receipt/plate
  const tokens = trimmed.split('|').map((s) => s.trim()).filter(Boolean);
  const primary = tokens[0] ?? trimmed;
  const maybePlate = normalizePlate(tokens[1] ?? primary);

  const pool = await ensurePgReady();
  const { rows } = await pool.query(
    `${PG_SESSION_JOIN}
     LEFT JOIN payments p ON p.session_id = ps.id
     WHERE upper(ps.ticket_code) = upper($1)
        OR upper(p.receipt_number) = upper($1)
        OR v.plate = $2
     ORDER BY CASE WHEN ps.status IN ('PAID', 'PARKED') THEN 0 ELSE 1 END, ps.entry_time DESC
     LIMIT 1`,
    [primary, maybePlate]
  );
  if (!rows[0]) return null;
  return (await hydratePgSessions([rows[0]]))[0];
}

export async function pgListSessions(filters?: {
  activeOnly?: boolean;
  historyOnly?: boolean;
  ownerUserId?: number;
  ownerEmail?: string;
  query?: string;
  shiftType?: ShiftType;
  limit?: number;
}): Promise<ParkingSessionDetail[]> {
  const pool = await ensurePgReady();
  const where: string[] = [];
  const params: unknown[] = [];

  if (filters?.activeOnly) {
    where.push("ps.status IN ('PARKED', 'PAID')");
  } else if (filters?.historyOnly) {
    where.push("ps.status IN ('COMPLETED', 'CANCELLED')");
  }

  if (filters?.ownerUserId !== undefined) {
    if (filters.ownerEmail) {
      params.push(filters.ownerUserId, filters.ownerEmail);
      where.push(`(o.user_id = $${params.length - 1} OR lower(o.email) = lower($${params.length}))`);
    } else {
      params.push(filters.ownerUserId);
      where.push(`o.user_id = $${params.length}`);
    }
  }

  if (filters?.shiftType) {
    params.push(filters.shiftType);
    where.push(`ps.entry_shift_type = $${params.length}`);
  }

  if (filters?.query && filters.query.trim()) {
    params.push(`%${filters.query.trim().toLowerCase()}%`);
    const p = `$${params.length}`;
    where.push(
      `(lower(v.plate) LIKE ${p} OR lower(o.full_name) LIKE ${p} OR lower(o.document_id) LIKE ${p} OR lower(o.phone) LIKE ${p} OR lower(ps.ticket_code) LIKE ${p} OR lower(sp.code) LIKE ${p})`
    );
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const limitVal = filters?.limit ? Number(filters.limit) : 80;
  params.push(limitVal);

  const { rows } = await pool.query(
    `${PG_SESSION_JOIN} ${whereSql} ORDER BY ps.entry_time DESC LIMIT $${params.length}`,
    params
  );
  return hydratePgSessions(rows);
}

export async function pgCheckInVehicle(input: {
  plate: string;
  brand: string;
  model: string;
  color: string;
  vehicleType: VehicleType;
  photoUrl: string;
  ownerFullName: string;
  ownerDocumentId: string;
  ownerPhone: string;
  ownerEmail?: string;
  spotId: number;
  notes?: string;
  inspectionChecklist?: string[];
  actorId: number;
}): Promise<ParkingSessionDetail> {
  const cleanPlate = normalizePlate(input.plate);
  if (cleanPlate.length < 4) throw new Error('INVALID_PLATE');

  const pool = await ensurePgReady();
  const client = await pool.connect();
  const now = new Date();
  const nowIso = now.toISOString();

  try {
    await client.query('BEGIN');

    const shiftRes = await client.query<{ id: string; shift_type: ShiftType }>(
      "SELECT id, shift_type FROM shifts WHERE status = 'OPEN' ORDER BY id DESC LIMIT 1"
    );
    const activeShift = shiftRes.rows[0];
    if (!activeShift) throw new Error('NO_ACTIVE_SHIFT');

    const spotRes = await client.query<{ id: string; status: SpotStatus; code: string }>(
      'SELECT id, status, code FROM parking_spots WHERE id = $1 FOR UPDATE',
      [input.spotId]
    );
    const spot = spotRes.rows[0];
    if (!spot) throw new Error('SPOT_NOT_FOUND');
    if (spot.status !== 'AVAILABLE') throw new Error('SPOT_NOT_AVAILABLE');

    const cleanEmail = input.ownerEmail?.trim().toLowerCase() || null;
    const cleanDoc = input.ownerDocumentId.trim().toUpperCase();

    const matchedUserRes = cleanEmail
      ? await client.query<{ id: string }>(
          'SELECT id FROM users WHERE lower(email) = lower($1) OR document_id = $2 LIMIT 1',
          [cleanEmail, cleanDoc]
        )
      : await client.query<{ id: string }>(
          'SELECT id FROM users WHERE document_id = $1 LIMIT 1',
          [cleanDoc]
        );
    const matchedUserId = matchedUserRes.rows[0] ? Number(matchedUserRes.rows[0].id) : null;

    const existingOwnerRes = await client.query<{ id: string }>(
      'SELECT id FROM vehicle_owners WHERE document_id = $1 LIMIT 1',
      [cleanDoc]
    );
    let ownerId: number;
    if (existingOwnerRes.rows[0]) {
      ownerId = Number(existingOwnerRes.rows[0].id);
      await client.query(
        `UPDATE vehicle_owners
         SET full_name = $1, phone = $2, email = COALESCE($3, email), user_id = COALESCE(user_id, $4), updated_at = NOW()
         WHERE id = $5`,
        [input.ownerFullName.trim(), input.ownerPhone.trim(), cleanEmail, matchedUserId, ownerId]
      );
    } else {
      const ins = await client.query<{ id: string }>(
        `INSERT INTO vehicle_owners (user_id, full_name, document_id, phone, email)
         VALUES ($1,$2,$3,$4,$5) RETURNING id`,
        [matchedUserId, input.ownerFullName.trim(), cleanDoc, input.ownerPhone.trim(), cleanEmail]
      );
      ownerId = Number(ins.rows[0].id);
    }

    const existingVehRes = await client.query<{ id: string }>(
      'SELECT id FROM vehicles WHERE plate = $1 LIMIT 1',
      [cleanPlate]
    );
    let vehicleId: number;
    if (existingVehRes.rows[0]) {
      vehicleId = Number(existingVehRes.rows[0].id);
      const already = await client.query(
        "SELECT id FROM parking_sessions WHERE vehicle_id = $1 AND status IN ('PARKED', 'PAID') LIMIT 1",
        [vehicleId]
      );
      if (already.rows.length > 0) throw new Error('VEHICLE_ALREADY_PARKED');

      await client.query(
        `UPDATE vehicles
         SET owner_id = $1, brand = $2, model = $3, color = $4, vehicle_type = $5, image_url = $6, updated_at = NOW()
         WHERE id = $7`,
        [ownerId, input.brand.trim(), input.model.trim(), input.color.trim(), input.vehicleType, input.photoUrl, vehicleId]
      );
    } else {
      const insV = await client.query<{ id: string }>(
        `INSERT INTO vehicles (plate, owner_id, brand, model, color, vehicle_type, image_url)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [cleanPlate, ownerId, input.brand.trim(), input.model.trim(), input.color.trim(), input.vehicleType, input.photoUrl]
      );
      vehicleId = Number(insV.rows[0].id);
    }

    const seqRes = await client.query<{ next_id: string }>(
      'SELECT COALESCE(MAX(id), 0) + 1 AS next_id FROM parking_sessions'
    );
    const ticketCode = `PKF-${now.getFullYear()}-${String(Number(seqRes.rows[0].next_id) + 1000).padStart(4, '0')}`;

    const sessRes = await client.query<{ id: string }>(
      `INSERT INTO parking_sessions
        (ticket_code, vehicle_id, spot_id, entry_shift_id, checked_in_by,
         entry_photo_url, entry_time, entry_shift_type, status, notes, inspection_checklist)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'PARKED',$9,$10::jsonb) RETURNING id`,
      [
        ticketCode,
        vehicleId,
        spot.id,
        activeShift.id,
        input.actorId,
        input.photoUrl,
        nowIso,
        activeShift.shift_type,
        input.notes?.trim() || null,
        JSON.stringify(input.inspectionChecklist ?? []),
      ]
    );
    const sessionId = Number(sessRes.rows[0].id);

    await client.query("UPDATE parking_spots SET status = 'OCCUPIED', updated_at = NOW() WHERE id = $1", [
      spot.id,
    ]);
    await pgLogAuditClient(client, input.actorId, 'VEHICLE_CHECK_IN', 'SESSION', String(sessionId), {
      plate: cleanPlate,
      spotCode: spot.code,
      shiftType: activeShift.shift_type,
      ticketCode,
    });

    await client.query('COMMIT');
    const created = await pgGetSessionDetailById(sessionId);
    if (!created) throw new Error('Failed to load created session');
    return created;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function pgProcessSessionPayment(input: {
  sessionId: number;
  method: PaymentMethod;
  referenceCode?: string;
  checkoutNow: boolean;
  actorId: number;
}): Promise<ParkingSessionDetail> {
  const pool = await ensurePgReady();
  const client = await pool.connect();
  const now = new Date();
  const nowIso = now.toISOString();

  try {
    await client.query('BEGIN');
    const sessRes = await client.query(
      `SELECT ps.*, v.vehicle_type, v.plate, sp.code AS spot_code
       FROM parking_sessions ps
       JOIN vehicles v ON v.id = ps.vehicle_id
       JOIN parking_spots sp ON sp.id = ps.spot_id
       WHERE ps.id = $1 FOR UPDATE OF ps`,
      [input.sessionId]
    );
    const raw = sessRes.rows[0];
    if (!raw) throw new Error('SESSION_NOT_FOUND');
    if (raw.status === 'COMPLETED' || raw.status === 'CANCELLED') throw new Error('SESSION_ALREADY_CLOSED');
    if (raw.status === 'PAID') throw new Error('SESSION_ALREADY_PAID');

    const shiftRes = await client.query<{ id: string }>(
      "SELECT id FROM shifts WHERE status = 'OPEN' ORDER BY id DESC LIMIT 1"
    );
    const activeShift = shiftRes.rows[0];
    if (!activeShift) throw new Error('NO_ACTIVE_SHIFT');

    const tariffRes = await client.query('SELECT * FROM tariff_configs WHERE vehicle_type = $1 LIMIT 1', [
      raw.vehicle_type,
    ]);
    const tariff = tariffRes.rows[0] ? mapTariff(tariffRes.rows[0]) : (await pgListTariffs())[0];

    const quote = calculateParkingFee(new Date(toIso(raw.entry_time)), now, tariff);
    const paySeqRes = await client.query<{ next_id: string }>(
      'SELECT COALESCE(MAX(id), 0) + 1 AS next_id FROM payments'
    );
    const receiptNumber = `REC-${now.getFullYear()}-${String(Number(paySeqRes.rows[0].next_id) + 1000).padStart(4, '0')}`;
    const refCode =
      input.referenceCode?.trim() ||
      `${input.method.slice(0, 3)}-${Math.floor(10000 + Math.random() * 90000)}`;

    await client.query(
      `INSERT INTO payments
        (receipt_number, session_id, shift_id, processed_by, amount, currency_code, method, payment_status, paid_at, reference_code)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'COMPLETED',$8,$9)`,
      [receiptNumber, raw.id, activeShift.id, input.actorId, quote.totalAmount, quote.currencyCode, input.method, nowIso, refCode]
    );

    const nextStatus: SessionStatus = input.checkoutNow ? 'COMPLETED' : 'PAID';
    await client.query(
      `UPDATE parking_sessions
       SET status = $1, exit_time = $2, exit_shift_id = $3, checked_out_by = $4,
           day_minutes = $5, night_minutes = $6, day_amount = $7, night_amount = $8, total_amount = $9, updated_at = NOW()
       WHERE id = $10`,
      [
        nextStatus,
        input.checkoutNow ? nowIso : null,
        input.checkoutNow ? activeShift.id : null,
        input.checkoutNow ? input.actorId : null,
        quote.dayMinutes,
        quote.nightMinutes,
        quote.dayAmount,
        quote.nightAmount,
        quote.totalAmount,
        raw.id,
      ]
    );

    if (input.checkoutNow) {
      await client.query("UPDATE parking_spots SET status = 'AVAILABLE', updated_at = NOW() WHERE id = $1", [
        raw.spot_id,
      ]);
    }

    await pgLogAuditClient(client, input.actorId, 'PAYMENT_PROCESSED', 'SESSION', String(raw.id), {
      receiptNumber,
      plate: raw.plate,
      amount: quote.totalAmount,
      method: input.method,
      checkoutNow: input.checkoutNow,
    });

    await client.query('COMMIT');
    const updated = await pgGetSessionDetailById(Number(raw.id));
    if (!updated) throw new Error('Failed to load paid session');
    return updated;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function pgCompleteSessionExit(
  sessionId: number,
  actorId: number
): Promise<ParkingSessionDetail> {
  const pool = await ensurePgReady();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const sessRes = await client.query<{ id: string; status: SessionStatus; spot_id: string }>(
      'SELECT id, status, spot_id FROM parking_sessions WHERE id = $1 FOR UPDATE',
      [sessionId]
    );
    const raw = sessRes.rows[0];
    if (!raw) throw new Error('SESSION_NOT_FOUND');
    if (raw.status !== 'PAID') throw new Error('SESSION_MUST_BE_PAID_FIRST');

    const shiftRes = await client.query<{ id: string }>(
      "SELECT id FROM shifts WHERE status = 'OPEN' ORDER BY id DESC LIMIT 1"
    );

    await client.query(
      `UPDATE parking_sessions
       SET status = 'COMPLETED', exit_time = NOW(), exit_shift_id = $1, checked_out_by = $2, updated_at = NOW()
       WHERE id = $3`,
      [shiftRes.rows[0]?.id ?? null, actorId, raw.id]
    );
    await client.query("UPDATE parking_spots SET status = 'AVAILABLE', updated_at = NOW() WHERE id = $1", [
      raw.spot_id,
    ]);
    await pgLogAuditClient(client, actorId, 'VEHICLE_CHECK_OUT', 'SESSION', String(raw.id), {});
    await client.query('COMMIT');

    const updated = await pgGetSessionDetailById(Number(raw.id));
    if (!updated) throw new Error('Failed to load completed session');
    return updated;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// ---------- AUDIT ----------

async function pgLogAuditClient(
  client: PoolClient,
  actorId: number | null,
  action: string,
  entityType: string,
  entityId: string,
  metadata: Record<string, unknown>
): Promise<void> {
  await client.query(
    `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
     VALUES ($1,$2,$3,$4,$5::jsonb)`,
    [actorId, action, entityType, entityId, JSON.stringify(metadata)]
  );
}

export async function pgLogAudit(
  actorId: number | null,
  action: string,
  entityType: string,
  entityId: string,
  metadata: Record<string, unknown>
): Promise<void> {
  const pool = await ensurePgReady();
  await pool.query(
    `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
     VALUES ($1,$2,$3,$4,$5::jsonb)`,
    [actorId, action, entityType, entityId, JSON.stringify(metadata)]
  );
}

export async function pgListAuditLogs(limit = 30): Promise<AuditLogEntry[]> {
  const pool = await ensurePgReady();
  const { rows } = await pool.query(
    `SELECT a.*, u.full_name AS actor_name
     FROM audit_logs a
     LEFT JOIN users u ON u.id = a.actor_user_id
     ORDER BY a.id DESC
     LIMIT $1`,
    [limit]
  );
  return rows.map((r) => ({
    id: Number(r.id),
    actorUserId: r.actor_user_id ? Number(r.actor_user_id) : null,
    actorName: r.actor_name ? String(r.actor_name) : null,
    action: String(r.action),
    entityType: String(r.entity_type),
    entityId: String(r.entity_id),
    metadata: typeof r.metadata === 'object' && r.metadata !== null ? (r.metadata as Record<string, unknown>) : {},
    createdAt: toIso(r.created_at),
  }));
}

// ---------- DASHBOARD SNAPSHOT ----------

export async function pgGetDashboardSnapshot(user: PublicUser): Promise<DashboardSnapshot> {
  const pool = await ensurePgReady();
  const isStaff = user.role === 'ADMIN' || user.role === 'OPERATOR';

  const [allActiveSessions, scopedActiveSessions, recentHistory, activeShift, tariffs, shifts, revRes, compRes, users, auditLogs] =
    await Promise.all([
      pgListSessions({ activeOnly: true }),
      isStaff
        ? pgListSessions({ activeOnly: true })
        : pgListSessions({ activeOnly: true, ownerUserId: user.id, ownerEmail: user.email }),
      isStaff
        ? pgListSessions({ historyOnly: true, limit: 40 })
        : pgListSessions({ historyOnly: true, ownerUserId: user.id, ownerEmail: user.email, limit: 20 }),
      pgGetActiveShift(),
      pgListTariffs(),
      isStaff ? pgListShifts(15) : Promise.resolve([]),
      pool.query(`
        SELECT
          COALESCE(SUM(p.amount), 0) AS total_rev,
          COALESCE(SUM(CASE WHEN s.shift_type = 'DAY' THEN p.amount ELSE 0 END), 0) AS day_rev,
          COALESCE(SUM(CASE WHEN s.shift_type = 'NIGHT' THEN p.amount ELSE 0 END), 0) AS night_rev
        FROM payments p
        JOIN shifts s ON s.id = p.shift_id
        WHERE p.payment_status = 'COMPLETED'
      `),
      pool.query(`
        SELECT COUNT(*) AS cnt, COALESCE(AVG(day_minutes + night_minutes), 0) AS avg_mins
        FROM parking_sessions
        WHERE status = 'COMPLETED'
      `),
      user.role === 'ADMIN' ? pgListUsers() : Promise.resolve(undefined),
      user.role === 'ADMIN' ? pgListAuditLogs(25) : Promise.resolve(undefined),
    ]);

  const allSpots = await pgListSpots(allActiveSessions);
  const scopedSpots: ParkingSpot[] = isStaff
    ? allSpots
    : allSpots.map((spot) => {
        if (!spot.activeSession) return spot;
        const isOwn = scopedActiveSessions.some((s) => s.id === spot.activeSession?.sessionId);
        return isOwn ? spot : { ...spot, activeSession: null };
      });

  const revRow = revRes.rows[0];
  const compRow = compRes.rows[0];
  const totalSpots = allSpots.length;
  const occupiedSpots = allSpots.filter((s) => s.status === 'OCCUPIED').length;

  const metrics: DashboardMetrics = {
    totalSpots,
    availableSpots: allSpots.filter((s) => s.status === 'AVAILABLE').length,
    occupiedSpots,
    reservedSpots: allSpots.filter((s) => s.status === 'RESERVED').length,
    maintenanceSpots: allSpots.filter((s) => s.status === 'MAINTENANCE').length,
    occupancyRate: totalSpots > 0 ? Math.round((occupiedSpots / totalSpots) * 100) : 0,
    activeVehiclesCount: allActiveSessions.length,
    paidPendingExitCount: allActiveSessions.filter((s) => s.status === 'PAID').length,
    todayRevenue: Math.round(Number(revRow.total_rev) * 100) / 100,
    dayShiftRevenue: Math.round(Number(revRow.day_rev) * 100) / 100,
    nightShiftRevenue: Math.round(Number(revRow.night_rev) * 100) / 100,
    totalCompletedToday: Number(compRow.cnt),
    averageStayMinutes: Math.round(Number(compRow.avg_mins)),
  };

  return {
    user,
    activeShift,
    metrics,
    spots: scopedSpots,
    activeSessions: scopedActiveSessions,
    recentHistory,
    tariffs,
    shifts,
    users,
    auditLogs,
  };
}
