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
import {
  calculateParkingFee,
  getShiftTypeForDate,
  normalizePlate,
} from '../../domain/tariff-engine.ts';
import { getDb } from '../db/sqlite.ts';

interface RawUserRow {
  id: number;
  email: string;
  password_hash: string;
  full_name: string;
  phone: string;
  document_id: string;
  role: Role;
  preferred_locale: Locale;
  is_active: number;
  created_at: string;
  updated_at: string;
}

function mapUser(row: RawUserRow): UserRecord {
  return {
    id: row.id,
    email: row.email,
    passwordHash: row.password_hash,
    fullName: row.full_name,
    phone: row.phone,
    documentId: row.document_id,
    role: row.role,
    preferredLocale: row.preferred_locale,
    isActive: Boolean(row.is_active),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toPublicUser(u: UserRecord): PublicUser {
  const { passwordHash: _ignored, ...rest } = u;
  return rest;
}

export function getUserRecordByEmail(email: string): UserRecord | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM users WHERE lower(email) = lower(?)')
    .get(email.trim()) as RawUserRow | undefined;
  return row ? mapUser(row) : null;
}

export function getUserById(id: number): PublicUser | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM users WHERE id = ?')
    .get(id) as RawUserRow | undefined;
  return row ? toPublicUser(mapUser(row)) : null;
}

export function listUsers(): PublicUser[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM users ORDER BY role ASC, full_name ASC')
    .all() as unknown as RawUserRow[];
  return rows.map((r) => toPublicUser(mapUser(r)));
}

export function createUserRecord(input: {
  email: string;
  passwordHash: string;
  fullName: string;
  phone: string;
  documentId: string;
  role: Role;
  preferredLocale: Locale;
  actorId: number | null;
}): PublicUser {
  const db = getDb();
  const nowIso = new Date().toISOString();
  const cleanEmail = input.email.trim().toLowerCase();
  const cleanDoc = input.documentId.trim().toUpperCase();
  const res = db
    .prepare(`
      INSERT INTO users (email, password_hash, full_name, phone, document_id, role, preferred_locale, is_active, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `)
    .run(
      cleanEmail,
      input.passwordHash,
      input.fullName.trim(),
      input.phone.trim(),
      cleanDoc,
      input.role,
      input.preferredLocale,
      nowIso,
      nowIso
    );

  const newId = Number(res.lastInsertRowid);
  if (input.role === 'CUSTOMER') {
    db.prepare(`
      UPDATE vehicle_owners SET user_id = ?, updated_at = ?
      WHERE user_id IS NULL AND (document_id = ? OR lower(email) = lower(?))
    `).run(newId, nowIso, cleanDoc, cleanEmail);
  }
  logAudit(input.actorId ?? newId, input.actorId ? 'USER_CREATED' : 'CUSTOMER_REGISTERED', 'USER', String(newId), {
    email: cleanEmail,
    role: input.role,
  });

  const created = getUserById(newId);
  if (!created) throw new Error('User creation failed');
  return created;
}

export function toggleUserActive(userId: number, isActive: boolean, actorId: number): PublicUser {
  const db = getDb();
  const nowIso = new Date().toISOString();
  db.prepare('UPDATE users SET is_active = ?, updated_at = ? WHERE id = ?').run(
    isActive ? 1 : 0,
    nowIso,
    userId
  );
  logAudit(actorId, isActive ? 'USER_ACTIVATED' : 'USER_DEACTIVATED', 'USER', String(userId), {});
  const updated = getUserById(userId);
  if (!updated) throw new Error('User not found');
  return updated;
}

export function updateUserLocale(userId: number, locale: Locale): void {
  const db = getDb();
  db.prepare('UPDATE users SET preferred_locale = ?, updated_at = ? WHERE id = ?').run(
    locale,
    new Date().toISOString(),
    userId
  );
}

// ---------- TARIFFS ----------

interface RawTariffRow {
  id: number;
  vehicle_type: VehicleType;
  day_hourly_rate: number;
  night_hourly_rate: number;
  night_flat_cap: number | null;
  grace_minutes: number;
  billing_increment_minutes: number;
  day_start_hour: number;
  night_start_hour: number;
  currency_code: string;
  updated_at: string;
}

function mapTariff(r: RawTariffRow): TariffConfig {
  return {
    id: r.id,
    vehicleType: r.vehicle_type,
    dayHourlyRate: Number(r.day_hourly_rate),
    nightHourlyRate: Number(r.night_hourly_rate),
    nightFlatCap: r.night_flat_cap !== null ? Number(r.night_flat_cap) : null,
    graceMinutes: Number(r.grace_minutes),
    billingIncrementMinutes: Number(r.billing_increment_minutes),
    dayStartHour: Number(r.day_start_hour),
    nightStartHour: Number(r.night_start_hour),
    currencyCode: r.currency_code,
    updatedAt: r.updated_at,
  };
}

export function listTariffs(): TariffConfig[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM tariff_configs ORDER BY id ASC')
    .all() as unknown as RawTariffRow[];
  return rows.map(mapTariff);
}

export function getTariffMap(): Map<VehicleType, TariffConfig> {
  const list = listTariffs();
  return new Map(list.map((t) => [t.vehicleType, t]));
}

export function updateTariffConfig(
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
): TariffConfig {
  const db = getDb();
  const nowIso = new Date().toISOString();
  db.prepare(`
    UPDATE tariff_configs
    SET day_hourly_rate = ?,
        night_hourly_rate = ?,
        night_flat_cap = ?,
        grace_minutes = ?,
        billing_increment_minutes = ?,
        day_start_hour = ?,
        night_start_hour = ?,
        updated_by = ?,
        updated_at = ?
    WHERE vehicle_type = ?
  `).run(
    patch.dayHourlyRate,
    patch.nightHourlyRate,
    patch.nightFlatCap,
    patch.graceMinutes,
    patch.billingIncrementMinutes,
    patch.dayStartHour,
    patch.nightStartHour,
    actorId,
    nowIso,
    vehicleType
  );

  logAudit(actorId, 'TARIFF_UPDATED', 'TARIFF', vehicleType, patch);
  const row = db
    .prepare('SELECT * FROM tariff_configs WHERE vehicle_type = ?')
    .get(vehicleType) as RawTariffRow | undefined;
  if (!row) throw new Error('Tariff not found');
  return mapTariff(row);
}

// ---------- SHIFTS ----------

interface RawShiftRow {
  id: number;
  shift_type: ShiftType;
  operator_id: number;
  operator_name: string;
  operator_email: string;
  opened_at: string;
  closed_at: string | null;
  opening_cash: number;
  closing_cash: number | null;
  expected_cash: number;
  status: 'OPEN' | 'CLOSED';
  handover_notes: string | null;
  payments_total: number;
  cash_payments_total: number;
  digital_payments_total: number;
  check_ins_count: number;
  check_outs_count: number;
}

const SHIFT_BASE_SELECT = `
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

function mapShift(r: RawShiftRow): ShiftRecord {
  return {
    id: r.id,
    shiftType: r.shift_type,
    operatorId: r.operator_id,
    operatorName: r.operator_name,
    operatorEmail: r.operator_email,
    openedAt: r.opened_at,
    closedAt: r.closed_at,
    openingCash: Number(r.opening_cash),
    closingCash: r.closing_cash !== null ? Number(r.closing_cash) : null,
    expectedCash: Math.round((Number(r.opening_cash) + Number(r.cash_payments_total)) * 100) / 100,
    status: r.status,
    handoverNotes: r.handover_notes,
    paymentsTotal: Math.round(Number(r.payments_total) * 100) / 100,
    cashPaymentsTotal: Math.round(Number(r.cash_payments_total) * 100) / 100,
    digitalPaymentsTotal: Math.round(Number(r.digital_payments_total) * 100) / 100,
    checkInsCount: Number(r.check_ins_count),
    checkOutsCount: Number(r.check_outs_count),
  };
}

export function getActiveShift(): ShiftRecord | null {
  const db = getDb();
  const row = db
    .prepare(`${SHIFT_BASE_SELECT} WHERE s.status = 'OPEN' ORDER BY s.id DESC LIMIT 1`)
    .get() as RawShiftRow | undefined;
  return row ? mapShift(row) : null;
}

export function listShifts(limit = 20): ShiftRecord[] {
  const db = getDb();
  const rows = db
    .prepare(`${SHIFT_BASE_SELECT} ORDER BY s.id DESC LIMIT ?`)
    .all(limit) as unknown as RawShiftRow[];
  return rows.map(mapShift);
}

export function closeAndOpenShift(input: {
  nextShiftType: ShiftType;
  operatorId: number;
  closingCash?: number;
  openingCash: number;
  handoverNotes?: string;
  actorId: number;
}): ShiftRecord {
  const db = getDb();
  const nowIso = new Date().toISOString();

  db.exec('BEGIN IMMEDIATE');
  try {
    const active = db
      .prepare("SELECT * FROM shifts WHERE status = 'OPEN' LIMIT 1")
      .get() as { id: number; opening_cash: number } | undefined;

    if (active) {
      const cashRow = db
        .prepare("SELECT COALESCE(SUM(amount), 0) AS total FROM payments WHERE shift_id = ? AND method = 'CASH' AND payment_status = 'COMPLETED'")
        .get(active.id) as { total: number };
      const expectedCash = Math.round((Number(active.opening_cash) + Number(cashRow.total)) * 100) / 100;
      const declaredCash = input.closingCash !== undefined ? input.closingCash : expectedCash;

      db.prepare(`
        UPDATE shifts
        SET status = 'CLOSED',
            closed_at = ?,
            closing_cash = ?,
            expected_cash = ?,
            handover_notes = COALESCE(?, handover_notes)
        WHERE id = ?
      `).run(nowIso, declaredCash, expectedCash, input.handoverNotes?.trim() || null, active.id);

      logAuditInternal(db, input.actorId, 'SHIFT_CLOSED', 'SHIFT', String(active.id), {
        declaredCash,
        expectedCash,
      });
    }

    const res = db
      .prepare(`
        INSERT INTO shifts (shift_type, operator_id, opened_at, opening_cash, expected_cash, status, handover_notes, created_at)
        VALUES (?, ?, ?, ?, ?, 'OPEN', ?, ?)
      `)
      .run(
        input.nextShiftType,
        input.operatorId,
        nowIso,
        input.openingCash,
        input.openingCash,
        input.handoverNotes?.trim() || null,
        nowIso
      );

    const newShiftId = Number(res.lastInsertRowid);
    logAuditInternal(db, input.actorId, 'SHIFT_OPENED', 'SHIFT', String(newShiftId), {
      shiftType: input.nextShiftType,
      openingCash: input.openingCash,
    });

    db.exec('COMMIT');
    const created = getActiveShift();
    if (!created) throw new Error('Failed to retrieve opened shift');
    return created;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

// ---------- SPOTS ----------

interface RawSpotRow {
  id: number;
  code: string;
  zone: 'A' | 'B' | 'C';
  zone_label_es: string;
  zone_label_en: string;
  floor_level: number;
  spot_type: SpotType;
  status: SpotStatus;
  notes: string | null;
}

export function listSpots(activeSessions: ParkingSessionDetail[]): ParkingSpot[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM parking_spots ORDER BY zone ASC, code ASC')
    .all() as unknown as RawSpotRow[];

  const sessionBySpotId = new Map<number, ParkingSessionDetail>();
  for (const s of activeSessions) {
    sessionBySpotId.set(s.spot.id, s);
  }

  return rows.map((r) => {
    const sess = sessionBySpotId.get(r.id);
    return {
      id: r.id,
      code: r.code,
      zone: r.zone,
      zoneLabelEs: r.zone_label_es,
      zoneLabelEn: r.zone_label_en,
      floorLevel: Number(r.floor_level),
      spotType: r.spot_type,
      status: sess ? 'OCCUPIED' : r.status,
      notes: r.notes,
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

export function updateSpotStatus(
  spotId: number,
  status: 'AVAILABLE' | 'RESERVED' | 'MAINTENANCE',
  notes: string | null,
  actorId: number
): void {
  const db = getDb();
  const active = db
    .prepare("SELECT id FROM parking_sessions WHERE spot_id = ? AND status IN ('PARKED', 'PAID')")
    .get(spotId) as { id: number } | undefined;
  if (active) {
    throw new Error('SPOT_CURRENTLY_OCCUPIED');
  }
  db.prepare('UPDATE parking_spots SET status = ?, notes = ?, updated_at = ? WHERE id = ?').run(
    status,
    notes,
    new Date().toISOString(),
    spotId
  );
  logAudit(actorId, 'SPOT_UPDATED', 'SPOT', String(spotId), { status, notes });
}

export function createParkingSpot(input: {
  code: string;
  zone: 'A' | 'B' | 'C';
  floorLevel: number;
  spotType: SpotType;
  notes?: string;
  actorId: number;
}): number {
  const db = getDb();
  const zoneLabels: Record<'A' | 'B' | 'C', { es: string; en: string }> = {
    A: { es: 'Zona A · Cubierta', en: 'Zone A · Covered' },
    B: { es: 'Zona B · Estándar', en: 'Zone B · Standard' },
    C: { es: 'Zona C · Eléctricos / P2', en: 'Zone C · EV & Level 2' },
  };
  const cleanCode = input.code.trim().toUpperCase();
  const res = db
    .prepare(`
      INSERT INTO parking_spots (code, zone, zone_label_es, zone_label_en, floor_level, spot_type, status, notes, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 'AVAILABLE', ?, ?)
    `)
    .run(
      cleanCode,
      input.zone,
      zoneLabels[input.zone].es,
      zoneLabels[input.zone].en,
      input.floorLevel,
      input.spotType,
      input.notes?.trim() || null,
      new Date().toISOString()
    );
  const id = Number(res.lastInsertRowid);
  logAudit(input.actorId, 'SPOT_CREATED', 'SPOT', String(id), { code: cleanCode, zone: input.zone });
  return id;
}

// ---------- SESSIONS & CHECK-IN ----------

interface RawSessionRow {
  id: number;
  ticket_code: string;
  status: SessionStatus;
  entry_time: string;
  exit_time: string | null;
  entry_shift_id: number;
  exit_shift_id: number | null;
  entry_shift_type: ShiftType;
  entry_photo_url: string;
  day_minutes: number;
  night_minutes: number;
  day_amount: number;
  night_amount: number;
  total_amount: number;
  notes: string | null;
  inspection_checklist: string | null;
  checked_in_by_name: string;
  checked_out_by_name: string | null;
  spot_id: number;
  spot_code: string;
  spot_zone: 'A' | 'B' | 'C';
  spot_zone_es: string;
  spot_zone_en: string;
  spot_floor: number;
  spot_type: SpotType;
  vehicle_id: number;
  plate: string;
  brand: string;
  model: string;
  color: string;
  vehicle_type: VehicleType;
  vehicle_image_url: string;
  owner_id: number;
  owner_user_id: number | null;
  owner_name: string;
  owner_doc: string;
  owner_phone: string;
  owner_email: string | null;
}

const SESSION_JOIN_QUERY = `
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

interface RawPaymentRow {
  id: number;
  receipt_number: string;
  session_id: number;
  shift_id: number;
  processed_by: number | null;
  processed_by_name: string | null;
  amount: number;
  currency_code: string;
  method: PaymentMethod;
  payment_status: 'COMPLETED' | 'REFUNDED';
  paid_at: string;
  reference_code: string | null;
}

function hydrateSessions(rows: RawSessionRow[]): ParkingSessionDetail[] {
  if (rows.length === 0) return [];
  const db = getDb();
  const tariffMap = getTariffMap();
  const now = new Date();

  const ids = rows.map((r) => r.id);
  const placeholders = ids.map(() => '?').join(',');
  const payRows = db
    .prepare(`
      SELECT p.*, u.full_name AS processed_by_name
      FROM payments p
      LEFT JOIN users u ON u.id = p.processed_by
      WHERE p.session_id IN (${placeholders})
      ORDER BY p.id DESC
    `)
    .all(...ids) as unknown as RawPaymentRow[];

  const payBySession = new Map<number, PaymentRecord>();
  for (const pr of payRows) {
    if (!payBySession.has(pr.session_id)) {
      payBySession.set(pr.session_id, {
        id: pr.id,
        receiptNumber: pr.receipt_number,
        sessionId: pr.session_id,
        shiftId: pr.shift_id,
        processedBy: pr.processed_by,
        processedByName: pr.processed_by_name,
        amount: Number(pr.amount),
        currencyCode: pr.currency_code,
        method: pr.method,
        paymentStatus: pr.payment_status,
        paidAt: pr.paid_at,
        referenceCode: pr.reference_code,
      });
    }
  }

  return rows.map((r) => {
    const tariff = tariffMap.get(r.vehicle_type) ?? listTariffs()[0];
    const refEndDate = r.exit_time ? new Date(r.exit_time) : now;
    const liveQuote = calculateParkingFee(new Date(r.entry_time), refEndDate, tariff);
    const payment = payBySession.get(r.id) ?? null;

    return {
      id: r.id,
      ticketCode: r.ticket_code,
      status: r.status,
      entryTime: r.entry_time,
      exitTime: r.exit_time,
      entryShiftId: r.entry_shift_id,
      exitShiftId: r.exit_shift_id,
      entryShiftType: r.entry_shift_type,
      entryPhotoUrl: r.entry_photo_url,
      dayMinutes: r.status === 'PARKED' ? liveQuote.dayMinutes : Number(r.day_minutes),
      nightMinutes: r.status === 'PARKED' ? liveQuote.nightMinutes : Number(r.night_minutes),
      dayAmount: r.status === 'PARKED' ? liveQuote.dayAmount : Number(r.day_amount),
      nightAmount: r.status === 'PARKED' ? liveQuote.nightAmount : Number(r.night_amount),
      totalAmount: r.status === 'PARKED' ? liveQuote.totalAmount : Number(r.total_amount),
      notes: r.notes,
      inspectionChecklist: (() => {
        try {
          const parsed = JSON.parse(r.inspection_checklist || '[]');
          return Array.isArray(parsed) ? parsed.map(String) : [];
        } catch {
          return [];
        }
      })(),
      checkedInByName: r.checked_in_by_name,
      checkedOutByName: r.checked_out_by_name,
      spot: {
        id: r.spot_id,
        code: r.spot_code,
        zone: r.spot_zone,
        zoneLabelEs: r.spot_zone_es,
        zoneLabelEn: r.spot_zone_en,
        floorLevel: Number(r.spot_floor),
        spotType: r.spot_type,
      },
      vehicle: {
        id: r.vehicle_id,
        plate: r.plate,
        brand: r.brand,
        model: r.model,
        color: r.color,
        vehicleType: r.vehicle_type,
        imageUrl: r.vehicle_image_url,
      },
      owner: {
        id: r.owner_id,
        userId: r.owner_user_id,
        fullName: r.owner_name,
        documentId: r.owner_doc,
        phone: r.owner_phone,
        email: r.owner_email,
      },
      payment,
      liveQuote,
    };
  });
}

export function getSessionDetailById(sessionId: number): ParkingSessionDetail | null {
  const db = getDb();
  const row = db
    .prepare(`${SESSION_JOIN_QUERY} WHERE ps.id = ?`)
    .get(sessionId) as RawSessionRow | undefined;
  if (!row) return null;
  return hydrateSessions([row])[0];
}

export function lookupSessionsByPlate(plateRaw: string): ParkingSessionDetail[] {
  const plate = normalizePlate(plateRaw);
  if (!plate) return [];
  const db = getDb();
  const rows = db
    .prepare(`${SESSION_JOIN_QUERY} WHERE v.plate = ? ORDER BY ps.entry_time DESC LIMIT 5`)
    .all(plate) as unknown as RawSessionRow[];
  return hydrateSessions(rows);
}

export function lookupSessionByQrOrCode(rawCode: string): ParkingSessionDetail | null {
  const trimmed = rawCode.trim();
  if (!trimmed) return null;
  const tokens = trimmed.split('|').map((s) => s.trim()).filter(Boolean);
  const primary = tokens[0] ?? trimmed;
  const maybePlate = normalizePlate(tokens[1] ?? primary);
  const db = getDb();
  const row = db
    .prepare(`
      ${SESSION_JOIN_QUERY}
      LEFT JOIN payments p ON p.session_id = ps.id
      WHERE upper(ps.ticket_code) = upper(?)
         OR upper(p.receipt_number) = upper(?)
         OR v.plate = ?
      ORDER BY CASE WHEN ps.status IN ('PAID', 'PARKED') THEN 0 ELSE 1 END, ps.entry_time DESC
      LIMIT 1
    `)
    .get(primary, primary, maybePlate) as RawSessionRow | undefined;
  return row ? hydrateSessions([row])[0] : null;
}

export function listSessions(filters?: {
  activeOnly?: boolean;
  historyOnly?: boolean;
  ownerUserId?: number;
  ownerEmail?: string;
  query?: string;
  shiftType?: ShiftType;
  limit?: number;
}): ParkingSessionDetail[] {
  const db = getDb();
  const where: string[] = [];
  const params: (string | number)[] = [];

  if (filters?.activeOnly) {
    where.push("ps.status IN ('PARKED', 'PAID')");
  } else if (filters?.historyOnly) {
    where.push("ps.status IN ('COMPLETED', 'CANCELLED')");
  }

  if (filters?.ownerUserId !== undefined) {
    if (filters.ownerEmail) {
      where.push('(o.user_id = ? OR lower(o.email) = lower(?))');
      params.push(filters.ownerUserId, filters.ownerEmail);
    } else {
      where.push('o.user_id = ?');
      params.push(filters.ownerUserId);
    }
  }

  if (filters?.shiftType) {
    where.push('ps.entry_shift_type = ?');
    params.push(filters.shiftType);
  }

  if (filters?.query && filters.query.trim()) {
    const q = `%${filters.query.trim().toLowerCase()}%`;
    where.push(
      '(lower(v.plate) LIKE ? OR lower(o.full_name) LIKE ? OR lower(o.document_id) LIKE ? OR lower(o.phone) LIKE ? OR lower(ps.ticket_code) LIKE ? OR lower(sp.code) LIKE ?)'
    );
    params.push(q, q, q, q, q, q);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const limitSql = filters?.limit ? `LIMIT ${Number(filters.limit)}` : 'LIMIT 80';

  const rows = db
    .prepare(`${SESSION_JOIN_QUERY} ${whereSql} ORDER BY ps.entry_time DESC ${limitSql}`)
    .all(...params) as unknown as RawSessionRow[];
  return hydrateSessions(rows);
}

export function checkInVehicle(input: {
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
}): ParkingSessionDetail {
  const db = getDb();
  const cleanPlate = normalizePlate(input.plate);
  if (cleanPlate.length < 4) {
    throw new Error('INVALID_PLATE');
  }

  const now = new Date();
  const nowIso = now.toISOString();

  db.exec('BEGIN IMMEDIATE');
  try {
    const activeShift = db
      .prepare("SELECT id, shift_type FROM shifts WHERE status = 'OPEN' ORDER BY id DESC LIMIT 1")
      .get() as { id: number; shift_type: ShiftType } | undefined;

    if (!activeShift) {
      throw new Error('NO_ACTIVE_SHIFT');
    }

    const spot = db
      .prepare('SELECT id, status, code FROM parking_spots WHERE id = ?')
      .get(input.spotId) as { id: number; status: SpotStatus; code: string } | undefined;
    if (!spot) throw new Error('SPOT_NOT_FOUND');
    if (spot.status !== 'AVAILABLE') throw new Error('SPOT_NOT_AVAILABLE');

    // Check if existing user matches owner email or document
    const cleanEmail = input.ownerEmail?.trim().toLowerCase() || null;
    const cleanDoc = input.ownerDocumentId.trim().toUpperCase();
    const matchedUser = cleanEmail
      ? (db
          .prepare('SELECT id FROM users WHERE lower(email) = lower(?) OR document_id = ? LIMIT 1')
          .get(cleanEmail, cleanDoc) as { id: number } | undefined)
      : (db
          .prepare('SELECT id FROM users WHERE document_id = ? LIMIT 1')
          .get(cleanDoc) as { id: number } | undefined);

    // Upsert owner by document_id
    const existingOwner = db
      .prepare('SELECT id FROM vehicle_owners WHERE document_id = ? LIMIT 1')
      .get(cleanDoc) as { id: number } | undefined;

    let ownerId: number;
    if (existingOwner) {
      ownerId = existingOwner.id;
      db.prepare(`
        UPDATE vehicle_owners
        SET full_name = ?, phone = ?, email = COALESCE(?, email), user_id = COALESCE(user_id, ?), updated_at = ?
        WHERE id = ?
      `).run(input.ownerFullName.trim(), input.ownerPhone.trim(), cleanEmail, matchedUser?.id ?? null, nowIso, ownerId);
    } else {
      ownerId = Number(
        db
          .prepare(`
            INSERT INTO vehicle_owners (user_id, full_name, document_id, phone, email, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
          `)
          .run(matchedUser?.id ?? null, input.ownerFullName.trim(), cleanDoc, input.ownerPhone.trim(), cleanEmail, nowIso, nowIso)
          .lastInsertRowid
      );
    }

    // Upsert vehicle by plate
    const existingVehicle = db
      .prepare('SELECT id FROM vehicles WHERE plate = ? LIMIT 1')
      .get(cleanPlate) as { id: number } | undefined;

    let vehicleId: number;
    if (existingVehicle) {
      vehicleId = existingVehicle.id;
      const alreadyParked = db
        .prepare("SELECT id FROM parking_sessions WHERE vehicle_id = ? AND status IN ('PARKED', 'PAID')")
        .get(vehicleId) as { id: number } | undefined;
      if (alreadyParked) {
        throw new Error('VEHICLE_ALREADY_PARKED');
      }

      db.prepare(`
        UPDATE vehicles
        SET owner_id = ?, brand = ?, model = ?, color = ?, vehicle_type = ?, image_url = ?, updated_at = ?
        WHERE id = ?
      `).run(
        ownerId,
        input.brand.trim(),
        input.model.trim(),
        input.color.trim(),
        input.vehicleType,
        input.photoUrl,
        nowIso,
        vehicleId
      );
    } else {
      vehicleId = Number(
        db
          .prepare(`
            INSERT INTO vehicles (plate, owner_id, brand, model, color, vehicle_type, image_url, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          .run(
            cleanPlate,
            ownerId,
            input.brand.trim(),
            input.model.trim(),
            input.color.trim(),
            input.vehicleType,
            input.photoUrl,
            nowIso,
            nowIso
          )
          .lastInsertRowid
      );
    }

    const seqRow = db
      .prepare('SELECT COALESCE(MAX(id), 0) + 1 AS next_id FROM parking_sessions')
      .get() as { next_id: number };
    const ticketCode = `PKF-${now.getFullYear()}-${String(seqRow.next_id + 1000).padStart(4, '0')}`;

    const sessionRes = db
      .prepare(`
        INSERT INTO parking_sessions
          (ticket_code, vehicle_id, spot_id, entry_shift_id, checked_in_by,
           entry_photo_url, entry_time, entry_shift_type, status, notes, inspection_checklist, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PARKED', ?, ?, ?, ?)
      `)
      .run(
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
        nowIso,
        nowIso
      );

    const sessionId = Number(sessionRes.lastInsertRowid);
    db.prepare("UPDATE parking_spots SET status = 'OCCUPIED', updated_at = ? WHERE id = ?").run(
      nowIso,
      spot.id
    );

    logAuditInternal(db, input.actorId, 'VEHICLE_CHECK_IN', 'SESSION', String(sessionId), {
      plate: cleanPlate,
      spotCode: spot.code,
      shiftType: activeShift.shift_type,
      ticketCode,
    });

    db.exec('COMMIT');

    const created = getSessionDetailById(sessionId);
    if (!created) throw new Error('Failed to load created session');
    return created;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function processSessionPayment(input: {
  sessionId: number;
  method: PaymentMethod;
  referenceCode?: string;
  checkoutNow: boolean;
  actorId: number;
}): ParkingSessionDetail {
  const db = getDb();
  const now = new Date();
  const nowIso = now.toISOString();

  db.exec('BEGIN IMMEDIATE');
  try {
    const raw = db
      .prepare(`
        SELECT ps.*, v.vehicle_type, v.plate, sp.code AS spot_code
        FROM parking_sessions ps
        JOIN vehicles v ON v.id = ps.vehicle_id
        JOIN parking_spots sp ON sp.id = ps.spot_id
        WHERE ps.id = ?
      `)
      .get(input.sessionId) as
      | {
          id: number;
          status: SessionStatus;
          entry_time: string;
          spot_id: number;
          vehicle_type: VehicleType;
          plate: string;
          spot_code: string;
        }
      | undefined;

    if (!raw) throw new Error('SESSION_NOT_FOUND');
    if (raw.status === 'COMPLETED' || raw.status === 'CANCELLED') {
      throw new Error('SESSION_ALREADY_CLOSED');
    }
    if (raw.status === 'PAID') {
      throw new Error('SESSION_ALREADY_PAID');
    }

    const activeShift = db
      .prepare("SELECT id, opening_cash FROM shifts WHERE status = 'OPEN' ORDER BY id DESC LIMIT 1")
      .get() as { id: number; opening_cash: number } | undefined;
    if (!activeShift) throw new Error('NO_ACTIVE_SHIFT');

    const tariffRow = db
      .prepare('SELECT * FROM tariff_configs WHERE vehicle_type = ?')
      .get(raw.vehicle_type) as RawTariffRow | undefined;
    const tariff = tariffRow ? mapTariff(tariffRow) : listTariffs()[0];

    const quote = calculateParkingFee(new Date(raw.entry_time), now, tariff);
    const paySeqRow = db
      .prepare('SELECT COALESCE(MAX(id), 0) + 1 AS next_id FROM payments')
      .get() as { next_id: number };
    const receiptNumber = `REC-${now.getFullYear()}-${String(paySeqRow.next_id + 1000).padStart(4, '0')}`;
    const refCode =
      input.referenceCode?.trim() ||
      `${input.method.slice(0, 3)}-${Math.floor(10000 + Math.random() * 90000)}`;

    db.prepare(`
      INSERT INTO payments
        (receipt_number, session_id, shift_id, processed_by, amount, currency_code, method, payment_status, paid_at, reference_code)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'COMPLETED', ?, ?)
    `).run(
      receiptNumber,
      raw.id,
      activeShift.id,
      input.actorId,
      quote.totalAmount,
      quote.currencyCode,
      input.method,
      nowIso,
      refCode
    );

    const nextStatus: SessionStatus = input.checkoutNow ? 'COMPLETED' : 'PAID';
    db.prepare(`
      UPDATE parking_sessions
      SET status = ?,
          exit_time = ?,
          exit_shift_id = ?,
          checked_out_by = ?,
          day_minutes = ?,
          night_minutes = ?,
          day_amount = ?,
          night_amount = ?,
          total_amount = ?,
          updated_at = ?
      WHERE id = ?
    `).run(
      nextStatus,
      input.checkoutNow ? nowIso : null,
      input.checkoutNow ? activeShift.id : null,
      input.checkoutNow ? input.actorId : null,
      quote.dayMinutes,
      quote.nightMinutes,
      quote.dayAmount,
      quote.nightAmount,
      quote.totalAmount,
      nowIso,
      raw.id
    );

    if (input.checkoutNow) {
      db.prepare("UPDATE parking_spots SET status = 'AVAILABLE', updated_at = ? WHERE id = ?").run(
        nowIso,
        raw.spot_id
      );
    }

    logAuditInternal(db, input.actorId, 'PAYMENT_PROCESSED', 'SESSION', String(raw.id), {
      receiptNumber,
      plate: raw.plate,
      amount: quote.totalAmount,
      method: input.method,
      checkoutNow: input.checkoutNow,
    });

    db.exec('COMMIT');
    const updated = getSessionDetailById(raw.id);
    if (!updated) throw new Error('Failed to load paid session');
    return updated;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function completeSessionExit(sessionId: number, actorId: number): ParkingSessionDetail {
  const db = getDb();
  const nowIso = new Date().toISOString();

  db.exec('BEGIN IMMEDIATE');
  try {
    const raw = db
      .prepare('SELECT id, status, spot_id FROM parking_sessions WHERE id = ?')
      .get(sessionId) as { id: number; status: SessionStatus; spot_id: number } | undefined;
    if (!raw) throw new Error('SESSION_NOT_FOUND');
    if (raw.status !== 'PAID') throw new Error('SESSION_MUST_BE_PAID_FIRST');

    const activeShift = db
      .prepare("SELECT id FROM shifts WHERE status = 'OPEN' ORDER BY id DESC LIMIT 1")
      .get() as { id: number } | undefined;

    db.prepare(`
      UPDATE parking_sessions
      SET status = 'COMPLETED',
          exit_time = ?,
          exit_shift_id = ?,
          checked_out_by = ?,
          updated_at = ?
      WHERE id = ?
    `).run(nowIso, activeShift?.id ?? null, actorId, nowIso, raw.id);

    db.prepare("UPDATE parking_spots SET status = 'AVAILABLE', updated_at = ? WHERE id = ?").run(
      nowIso,
      raw.spot_id
    );

    logAuditInternal(db, actorId, 'VEHICLE_CHECK_OUT', 'SESSION', String(raw.id), {});
    db.exec('COMMIT');

    const updated = getSessionDetailById(raw.id);
    if (!updated) throw new Error('Failed to load completed session');
    return updated;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

// ---------- AUDIT LOGS ----------

function logAuditInternal(
  db: ReturnType<typeof getDb>,
  actorId: number | null,
  action: string,
  entityType: string,
  entityId: string,
  metadata: Record<string, unknown>
): void {
  db.prepare(`
    INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(actorId, action, entityType, entityId, JSON.stringify(metadata), new Date().toISOString());
}

export function logAudit(
  actorId: number | null,
  action: string,
  entityType: string,
  entityId: string,
  metadata: Record<string, unknown>
): void {
  logAuditInternal(getDb(), actorId, action, entityType, entityId, metadata);
}

export function listAuditLogs(limit = 30): AuditLogEntry[] {
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT a.*, u.full_name AS actor_name
      FROM audit_logs a
      LEFT JOIN users u ON u.id = a.actor_user_id
      ORDER BY a.id DESC
      LIMIT ?
    `)
    .all(limit) as unknown as Array<{
      id: number;
      actor_user_id: number | null;
      actor_name: string | null;
      action: string;
      entity_type: string;
      entity_id: string;
      metadata: string;
      created_at: string;
    }>;

  return rows.map((r) => ({
    id: r.id,
    actorUserId: r.actor_user_id,
    actorName: r.actor_name,
    action: r.action,
    entityType: r.entity_type,
    entityId: r.entity_id,
    metadata: (() => {
      try {
        return JSON.parse(r.metadata) as Record<string, unknown>;
      } catch {
        return {};
      }
    })(),
    createdAt: r.created_at,
  }));
}

// ---------- DASHBOARD SNAPSHOT ----------

export function getDashboardSnapshot(user: PublicUser): DashboardSnapshot {
  const db = getDb();
  const isStaff = user.role === 'ADMIN' || user.role === 'OPERATOR';

  const allActiveSessions = listSessions({ activeOnly: true });
  const scopedActiveSessions = isStaff
    ? allActiveSessions
    : listSessions({ activeOnly: true, ownerUserId: user.id, ownerEmail: user.email });

  const recentHistory = isStaff
    ? listSessions({ historyOnly: true, limit: 40 })
    : listSessions({ historyOnly: true, ownerUserId: user.id, ownerEmail: user.email, limit: 20 });

  const allSpots = listSpots(allActiveSessions);
  // Customers see parking occupancy availability & only details for their own vehicle
  const scopedSpots: ParkingSpot[] = isStaff
    ? allSpots
    : allSpots.map((spot) => {
        if (!spot.activeSession) return spot;
        const isOwn = scopedActiveSessions.some((s) => s.id === spot.activeSession?.sessionId);
        return isOwn
          ? spot
          : {
              ...spot,
              activeSession: null,
            };
      });

  const activeShift = getActiveShift();
  const tariffs = listTariffs();
  const shifts = isStaff ? listShifts(15) : [];

  // Revenue metrics
  const revRow = db
    .prepare(`
      SELECT
        COALESCE(SUM(p.amount), 0) AS total_rev,
        COALESCE(SUM(CASE WHEN s.shift_type = 'DAY' THEN p.amount ELSE 0 END), 0) AS day_rev,
        COALESCE(SUM(CASE WHEN s.shift_type = 'NIGHT' THEN p.amount ELSE 0 END), 0) AS night_rev
      FROM payments p
      JOIN shifts s ON s.id = p.shift_id
      WHERE p.payment_status = 'COMPLETED'
    `)
    .get() as { total_rev: number; day_rev: number; night_rev: number };

  const completedStats = db
    .prepare(`
      SELECT
        COUNT(*) AS cnt,
        COALESCE(AVG(day_minutes + night_minutes), 0) AS avg_mins
      FROM parking_sessions
      WHERE status = 'COMPLETED'
    `)
    .get() as { cnt: number; avg_mins: number };

  const totalSpots = allSpots.length;
  const occupiedSpots = allSpots.filter((s) => s.status === 'OCCUPIED').length;
  const reservedSpots = allSpots.filter((s) => s.status === 'RESERVED').length;
  const maintenanceSpots = allSpots.filter((s) => s.status === 'MAINTENANCE').length;
  const availableSpots = allSpots.filter((s) => s.status === 'AVAILABLE').length;

  const metrics: DashboardMetrics = {
    totalSpots,
    availableSpots,
    occupiedSpots,
    reservedSpots,
    maintenanceSpots,
    occupancyRate: totalSpots > 0 ? Math.round((occupiedSpots / totalSpots) * 100) : 0,
    activeVehiclesCount: allActiveSessions.length,
    paidPendingExitCount: allActiveSessions.filter((s) => s.status === 'PAID').length,
    todayRevenue: Math.round(Number(revRow.total_rev) * 100) / 100,
    dayShiftRevenue: Math.round(Number(revRow.day_rev) * 100) / 100,
    nightShiftRevenue: Math.round(Number(revRow.night_rev) * 100) / 100,
    totalCompletedToday: Number(completedStats.cnt),
    averageStayMinutes: Math.round(Number(completedStats.avg_mins)),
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
    users: user.role === 'ADMIN' ? listUsers() : undefined,
    auditLogs: user.role === 'ADMIN' ? listAuditLogs(25) : undefined,
  };
}
