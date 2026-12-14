import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { getShiftTypeForDate } from '../../domain/tariff-engine.ts';

let dbInstance: DatabaseSync | null = null;
let initializedPath: string | null = null;

function hashSeedPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function getDbPath(): string {
  if (process.env.PARKFLOW_DB_PATH) {
    return process.env.PARKFLOW_DB_PATH;
  }
  if (process.env.VERCEL) {
    return path.join(os.tmpdir(), 'parkflow.db');
  }
  return path.join(process.cwd(), 'data', 'parkflow.db');
}

export function resetDbForTests(): void {
  if (dbInstance) {
    try {
      dbInstance.close();
    } catch {
      // ignore
    }
  }
  dbInstance = null;
  initializedPath = null;
}

export function getDb(): DatabaseSync {
  const targetPath = getDbPath();
  if (dbInstance && initializedPath === targetPath) {
    return dbInstance;
  }

  if (targetPath !== ':memory:') {
    const dir = path.dirname(targetPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  const db = new DatabaseSync(targetPath);
  db.exec('PRAGMA foreign_keys = ON;');
  if (targetPath !== ':memory:') {
    try {
      db.exec('PRAGMA journal_mode = WAL;');
    } catch {
      // Fallback safely on serverless tmpfs
    }
    db.exec('PRAGMA busy_timeout = 5000;');
  }

  initSchema(db);
  seedIfEmpty(db);

  dbInstance = db;
  initializedPath = targetPath;
  return db;
}

function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      document_id TEXT NOT NULL UNIQUE,
      role TEXT NOT NULL CHECK (role IN ('ADMIN', 'OPERATOR', 'CUSTOMER')),
      preferred_locale TEXT NOT NULL DEFAULT 'es' CHECK (preferred_locale IN ('es', 'en')),
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS tariff_configs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      vehicle_type TEXT NOT NULL UNIQUE CHECK (vehicle_type IN ('SEDAN', 'SUV', 'PICKUP', 'HATCHBACK', 'EV', 'MOTORCYCLE')),
      day_hourly_rate REAL NOT NULL CHECK (day_hourly_rate >= 0),
      night_hourly_rate REAL NOT NULL CHECK (night_hourly_rate >= 0),
      night_flat_cap REAL CHECK (night_flat_cap IS NULL OR night_flat_cap >= 0),
      grace_minutes INTEGER NOT NULL DEFAULT 15 CHECK (grace_minutes >= 0),
      billing_increment_minutes INTEGER NOT NULL DEFAULT 15 CHECK (billing_increment_minutes IN (1, 15, 30, 60)),
      day_start_hour INTEGER NOT NULL DEFAULT 6 CHECK (day_start_hour BETWEEN 0 AND 23),
      night_start_hour INTEGER NOT NULL DEFAULT 18 CHECK (night_start_hour BETWEEN 0 AND 23),
      currency_code TEXT NOT NULL DEFAULT 'USD',
      updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS shifts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      shift_type TEXT NOT NULL CHECK (shift_type IN ('DAY', 'NIGHT')),
      operator_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      opened_at TEXT NOT NULL,
      closed_at TEXT,
      opening_cash REAL NOT NULL DEFAULT 0 CHECK (opening_cash >= 0),
      closing_cash REAL CHECK (closing_cash IS NULL OR closing_cash >= 0),
      expected_cash REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED')),
      handover_notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE UNIQUE INDEX IF NOT EXISTS shifts_single_open_idx
      ON shifts (status) WHERE status = 'OPEN';

    CREATE TABLE IF NOT EXISTS parking_spots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      zone TEXT NOT NULL CHECK (zone IN ('A', 'B', 'C')),
      zone_label_es TEXT NOT NULL,
      zone_label_en TEXT NOT NULL,
      floor_level INTEGER NOT NULL DEFAULT 1,
      spot_type TEXT NOT NULL CHECK (spot_type IN ('STANDARD', 'COVERED', 'EV', 'VIP', 'ACCESSIBLE')),
      status TEXT NOT NULL DEFAULT 'AVAILABLE' CHECK (status IN ('AVAILABLE', 'OCCUPIED', 'RESERVED', 'MAINTENANCE')),
      notes TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS vehicle_owners (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      full_name TEXT NOT NULL,
      document_id TEXT NOT NULL,
      phone TEXT NOT NULL,
      email TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS vehicle_owners_user_idx ON vehicle_owners (user_id);
    CREATE INDEX IF NOT EXISTS vehicle_owners_doc_idx ON vehicle_owners (document_id);

    CREATE TABLE IF NOT EXISTS vehicles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plate TEXT NOT NULL UNIQUE,
      owner_id INTEGER NOT NULL REFERENCES vehicle_owners(id) ON DELETE RESTRICT,
      brand TEXT NOT NULL,
      model TEXT NOT NULL,
      color TEXT NOT NULL,
      vehicle_type TEXT NOT NULL CHECK (vehicle_type IN ('SEDAN', 'SUV', 'PICKUP', 'HATCHBACK', 'EV', 'MOTORCYCLE')),
      image_url TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS vehicles_owner_idx ON vehicles (owner_id);

    CREATE TABLE IF NOT EXISTS parking_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_code TEXT NOT NULL UNIQUE,
      vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE RESTRICT,
      spot_id INTEGER NOT NULL REFERENCES parking_spots(id) ON DELETE RESTRICT,
      entry_shift_id INTEGER NOT NULL REFERENCES shifts(id) ON DELETE RESTRICT,
      exit_shift_id INTEGER REFERENCES shifts(id) ON DELETE RESTRICT,
      checked_in_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      checked_out_by INTEGER REFERENCES users(id) ON DELETE RESTRICT,
      entry_photo_url TEXT NOT NULL,
      entry_time TEXT NOT NULL,
      exit_time TEXT,
      entry_shift_type TEXT NOT NULL CHECK (entry_shift_type IN ('DAY', 'NIGHT')),
      status TEXT NOT NULL DEFAULT 'PARKED' CHECK (status IN ('PARKED', 'PAID', 'COMPLETED', 'CANCELLED')),
      day_minutes INTEGER NOT NULL DEFAULT 0,
      night_minutes INTEGER NOT NULL DEFAULT 0,
      day_amount REAL NOT NULL DEFAULT 0,
      night_amount REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL DEFAULT 0,
      notes TEXT,
      inspection_checklist TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE UNIQUE INDEX IF NOT EXISTS parking_sessions_one_active_vehicle_idx
      ON parking_sessions (vehicle_id)
      WHERE status IN ('PARKED', 'PAID');

    CREATE UNIQUE INDEX IF NOT EXISTS parking_sessions_one_active_spot_idx
      ON parking_sessions (spot_id)
      WHERE status IN ('PARKED', 'PAID');

    CREATE INDEX IF NOT EXISTS parking_sessions_status_entry_idx
      ON parking_sessions (status, entry_time DESC);

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      receipt_number TEXT NOT NULL UNIQUE,
      session_id INTEGER NOT NULL REFERENCES parking_sessions(id) ON DELETE RESTRICT,
      shift_id INTEGER NOT NULL REFERENCES shifts(id) ON DELETE RESTRICT,
      processed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      amount REAL NOT NULL CHECK (amount >= 0),
      currency_code TEXT NOT NULL DEFAULT 'USD',
      method TEXT NOT NULL CHECK (method IN ('CASH', 'CARD', 'TRANSFER', 'QR_DIGITAL')),
      payment_status TEXT NOT NULL DEFAULT 'COMPLETED' CHECK (payment_status IN ('COMPLETED', 'REFUNDED')),
      paid_at TEXT NOT NULL,
      reference_code TEXT
    );

    CREATE INDEX IF NOT EXISTS payments_session_idx ON payments (session_id);
    CREATE INDEX IF NOT EXISTS payments_shift_idx ON payments (shift_id);

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      metadata TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS uploaded_photos (
      id TEXT PRIMARY KEY,
      mime_type TEXT NOT NULL,
      data BLOB NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  try {
    db.exec("ALTER TABLE parking_sessions ADD COLUMN inspection_checklist TEXT NOT NULL DEFAULT '[]';");
  } catch {
    // Column already exists
  }
}

function seedIfEmpty(db: DatabaseSync): void {
  const countRow = db.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number };
  if (countRow.count > 0) return;

  const now = new Date();
  const isoAgo = (minutesAgo: number) =>
    new Date(now.getTime() - minutesAgo * 60_000).toISOString();

  db.exec('BEGIN IMMEDIATE');
  try {
    // 1. Seed Users (Admin, Day Operator, Night Operator, Customer)
    const insertUser = db.prepare(`
      INSERT INTO users (email, password_hash, full_name, phone, document_id, role, preferred_locale, is_active, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `);

    const nowIso = now.toISOString();
    const adminId = Number(
      insertUser.run(
        'admin@parkflow.app',
        hashSeedPassword('Admin123!'),
        'Carlos Mendoza',
        '+57 310 555 0101',
        'CC-1020458901',
        'ADMIN',
        'es',
        nowIso,
        nowIso
      ).lastInsertRowid
    );

    const dayOpId = Number(
      insertUser.run(
        'operador@parkflow.app',
        hashSeedPassword('Operador123!'),
        'Laura Gómez',
        '+57 312 555 0144',
        'CC-1032784112',
        'OPERATOR',
        'es',
        nowIso,
        nowIso
      ).lastInsertRowid
    );

    const nightOpId = Number(
      insertUser.run(
        'noche@parkflow.app',
        hashSeedPassword('Noche123!'),
        'Andrés Vargas',
        '+57 315 555 0198',
        'CC-1019334520',
        'OPERATOR',
        'en',
        nowIso,
        nowIso
      ).lastInsertRowid
    );

    const customerId = Number(
      insertUser.run(
        'cliente@parkflow.app',
        hashSeedPassword('Cliente123!'),
        'Sofía Ramírez',
        '+57 300 555 0177',
        'CC-1045992310',
        'CUSTOMER',
        'es',
        nowIso,
        nowIso
      ).lastInsertRowid
    );

    // 2. Seed Tariffs (Day 06:00-18:00 vs Night 18:00-06:00)
    const insertTariff = db.prepare(`
      INSERT INTO tariff_configs
        (vehicle_type, day_hourly_rate, night_hourly_rate, night_flat_cap, grace_minutes, billing_increment_minutes, day_start_hour, night_start_hour, currency_code, updated_by, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 6, 18, 'USD', ?, ?)
    `);

    const tariffsData: Array<[string, number, number, number | null, number, number]> = [
      ['SEDAN', 3.5, 2.25, 14.0, 15, 15],
      ['SUV', 4.5, 2.75, 16.0, 15, 15],
      ['PICKUP', 5.0, 3.0, 18.0, 15, 15],
      ['HATCHBACK', 3.0, 2.0, 12.0, 15, 15],
      ['EV', 4.0, 2.5, 15.0, 15, 15],
      ['MOTORCYCLE', 1.75, 1.25, 7.0, 15, 15],
    ];

    for (const [type, dayRate, nightRate, nightCap, grace, inc] of tariffsData) {
      insertTariff.run(type, dayRate, nightRate, nightCap, grace, inc, adminId, nowIso);
    }

    // 3. Seed Shifts (1 closed previous shift + 1 active current shift)
    const currentShiftType = getShiftTypeForDate(now, 6, 18);
    const prevShiftType = currentShiftType === 'DAY' ? 'NIGHT' : 'DAY';
    const prevOperatorId = prevShiftType === 'NIGHT' ? nightOpId : dayOpId;
    const activeOperatorId = currentShiftType === 'DAY' ? dayOpId : nightOpId;

    const insertShift = db.prepare(`
      INSERT INTO shifts (shift_type, operator_id, opened_at, closed_at, opening_cash, closing_cash, expected_cash, status, handover_notes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const prevShiftId = Number(
      insertShift.run(
        prevShiftType,
        prevOperatorId,
        isoAgo(16 * 60),
        isoAgo(4 * 60),
        100.0,
        118.5,
        118.5,
        'CLOSED',
        'Cierre sin novedades. Vehículo GLF-624 permaneció en estadía nocturna en celda B-05.',
        isoAgo(16 * 60)
      ).lastInsertRowid
    );

    const activeShiftId = Number(
      insertShift.run(
        currentShiftType,
        activeOperatorId,
        isoAgo(4 * 60),
        null,
        120.0,
        null,
        134.25,
        'OPEN',
        'Turno activo operando con normalidad en zonas A, B y C.',
        isoAgo(4 * 60)
      ).lastInsertRowid
    );

    // 4. Seed 24 Parking Spots across Zones A, B, C
    const insertSpot = db.prepare(`
      INSERT INTO parking_spots (code, zone, zone_label_es, zone_label_en, floor_level, spot_type, status, notes, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const spotIds: Record<string, number> = {};
    const spotSpecs: Array<[string, 'A' | 'B' | 'C', string, string, number, string, string, string | null]> = [
      // Zone A: Covered / VIP (Level 1)
      ['A-01', 'A', 'Zona A · Cubierta', 'Zone A · Covered', 1, 'VIP', 'AVAILABLE', null],
      ['A-02', 'A', 'Zona A · Cubierta', 'Zone A · Covered', 1, 'COVERED', 'OCCUPIED', null],
      ['A-03', 'A', 'Zona A · Cubierta', 'Zone A · Covered', 1, 'COVERED', 'AVAILABLE', null],
      ['A-04', 'A', 'Zona A · Cubierta', 'Zone A · Covered', 1, 'COVERED', 'OCCUPIED', null],
      ['A-05', 'A', 'Zona A · Cubierta', 'Zone A · Covered', 1, 'ACCESSIBLE', 'AVAILABLE', 'Acceso prioritario'],
      ['A-06', 'A', 'Zona A · Cubierta', 'Zone A · Covered', 1, 'VIP', 'OCCUPIED', null],
      ['A-07', 'A', 'Zona A · Cubierta', 'Zone A · Covered', 1, 'COVERED', 'AVAILABLE', null],
      ['A-08', 'A', 'Zona A · Cubierta', 'Zone A · Covered', 1, 'VIP', 'RESERVED', 'Reserva mensual ejecutiva'],
      // Zone B: Standard (Level 1)
      ['B-01', 'B', 'Zona B · Estándar', 'Zone B · Standard', 1, 'STANDARD', 'AVAILABLE', null],
      ['B-02', 'B', 'Zona B · Estándar', 'Zone B · Standard', 1, 'STANDARD', 'OCCUPIED', null],
      ['B-03', 'B', 'Zona B · Estándar', 'Zone B · Standard', 1, 'STANDARD', 'AVAILABLE', null],
      ['B-04', 'B', 'Zona B · Estándar', 'Zone B · Standard', 1, 'STANDARD', 'AVAILABLE', null],
      ['B-05', 'B', 'Zona B · Estándar', 'Zone B · Standard', 1, 'STANDARD', 'OCCUPIED', null],
      ['B-06', 'B', 'Zona B · Estándar', 'Zone B · Standard', 1, 'STANDARD', 'AVAILABLE', null],
      ['B-07', 'B', 'Zona B · Estándar', 'Zone B · Standard', 1, 'STANDARD', 'AVAILABLE', null],
      ['B-08', 'B', 'Zona B · Estándar', 'Zone B · Standard', 1, 'STANDARD', 'MAINTENANCE', 'Pintura de señalización'],
      // Zone C: EV & Level 2
      ['C-01', 'C', 'Zona C · Eléctricos / P2', 'Zone C · EV & Level 2', 2, 'EV', 'OCCUPIED', 'Cargador rápido 22kW'],
      ['C-02', 'C', 'Zona C · Eléctricos / P2', 'Zone C · EV & Level 2', 2, 'EV', 'AVAILABLE', 'Cargador rápido 22kW'],
      ['C-03', 'C', 'Zona C · Eléctricos / P2', 'Zone C · EV & Level 2', 2, 'EV', 'AVAILABLE', 'Cargador rápido 22kW'],
      ['C-04', 'C', 'Zona C · Eléctricos / P2', 'Zone C · EV & Level 2', 2, 'COVERED', 'AVAILABLE', null],
      ['C-05', 'C', 'Zona C · Eléctricos / P2', 'Zone C · EV & Level 2', 2, 'COVERED', 'AVAILABLE', null],
      ['C-06', 'C', 'Zona C · Eléctricos / P2', 'Zone C · EV & Level 2', 2, 'STANDARD', 'AVAILABLE', null],
      ['C-07', 'C', 'Zona C · Eléctricos / P2', 'Zone C · EV & Level 2', 2, 'STANDARD', 'AVAILABLE', null],
      ['C-08', 'C', 'Zona C · Eléctricos / P2', 'Zone C · EV & Level 2', 2, 'STANDARD', 'AVAILABLE', null],
    ];

    for (const s of spotSpecs) {
      spotIds[s[0]] = Number(insertSpot.run(...s, nowIso).lastInsertRowid);
    }

    // 5. Seed Owners & Vehicles
    const insertOwner = db.prepare(`
      INSERT INTO vehicle_owners (user_id, full_name, document_id, phone, email, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    const insertVehicle = db.prepare(`
      INSERT INTO vehicles (plate, owner_id, brand, model, color, vehicle_type, image_url, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const sofiaOwnerId = Number(
      insertOwner.run(customerId, 'Sofía Ramírez', 'CC-1045992310', '+57 300 555 0177', 'cliente@parkflow.app', nowIso, nowIso).lastInsertRowid
    );
    const mateoOwnerId = Number(
      insertOwner.run(null, 'Mateo Castillo', 'CC-1088441209', '+57 318 402 8891', 'mateo.castillo@mail.com', nowIso, nowIso).lastInsertRowid
    );
    const valentinaOwnerId = Number(
      insertOwner.run(null, 'Valentina Herrera', 'CC-1052778391', '+57 311 290 4412', 'v.herrera@mail.com', nowIso, nowIso).lastInsertRowid
    );
    const diegoOwnerId = Number(
      insertOwner.run(null, 'Diego Morales', 'CC-1015663021', '+57 314 780 1122', 'diego.morales@mail.com', nowIso, nowIso).lastInsertRowid
    );
    const camilaOwnerId = Number(
      insertOwner.run(null, 'Camila Duarte', 'CC-1022901843', '+57 316 540 9980', 'camila.duarte@mail.com', nowIso, nowIso).lastInsertRowid
    );
    const sebastianOwnerId = Number(
      insertOwner.run(null, 'Sebastián Rojas', 'CC-1030119044', '+57 320 887 6655', 's.rojas@mail.com', nowIso, nowIso).lastInsertRowid
    );
    const elenaOwnerId = Number(
      insertOwner.run(null, 'Elena Navarro', 'CC-1099234512', '+57 301 667 3409', 'elena.n@mail.com', nowIso, nowIso).lastInsertRowid
    );

    const vSofia = Number(
      insertVehicle.run('KLM-482', sofiaOwnerId, 'Toyota', 'RAV4 Hybrid', 'Blanco Perla', 'SUV', '/images/cars/car-suv-white.jpg', nowIso, nowIso).lastInsertRowid
    );
    const vMateo = Number(
      insertVehicle.run('RDM-905', mateoOwnerId, 'Mazda', '3 Grand Touring', 'Rojo Carmesí', 'SEDAN', '/images/cars/car-sedan-red.jpg', nowIso, nowIso).lastInsertRowid
    );
    const vValentina = Number(
      insertVehicle.run('EVX-710', valentinaOwnerId, 'Hyundai', 'IONIQ 5', 'Gris Cibernético', 'EV', '/images/cars/car-ev-blue.jpg', nowIso, nowIso).lastInsertRowid
    );
    const vDiego = Number(
      insertVehicle.run('TRK-318', diegoOwnerId, 'Ford', 'Ranger Wildtrak', 'Negro Obsidiana', 'PICKUP', '/images/cars/car-pickup-black.jpg', nowIso, nowIso).lastInsertRowid
    );
    const vCamila = Number(
      insertVehicle.run('GLF-624', camilaOwnerId, 'Volkswagen', 'Golf TSI', 'Plata Metálico', 'HATCHBACK', '/images/cars/car-hatchback-silver.jpg', nowIso, nowIso).lastInsertRowid
    );
    const vSebastian = Number(
      insertVehicle.run('BMW-770', sebastianOwnerId, 'BMW', 'M340i', 'Gris Grafito', 'SEDAN', '/images/cars/car-coupe-gray.jpg', nowIso, nowIso).lastInsertRowid
    );
    const vElena = Number(
      insertVehicle.run('HND-204', elenaOwnerId, 'Honda', 'Civic Touring', 'Rojo', 'SEDAN', '/images/cars/car-sedan-red.jpg', nowIso, nowIso).lastInsertRowid
    );

    // 6. Seed Active & Completed Parking Sessions
    const insertSession = db.prepare(`
      INSERT INTO parking_sessions
        (ticket_code, vehicle_id, spot_id, entry_shift_id, exit_shift_id, checked_in_by, checked_out_by,
         entry_photo_url, entry_time, exit_time, entry_shift_type, status,
         day_minutes, night_minutes, day_amount, night_amount, total_amount, notes, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const insertPayment = db.prepare(`
      INSERT INTO payments
        (receipt_number, session_id, shift_id, processed_by, amount, currency_code, method, payment_status, paid_at, reference_code)
      VALUES (?, ?, ?, ?, ?, 'USD', ?, 'COMPLETED', ?, ?)
    `);

    // 6 Active Sessions
    insertSession.run(
      'PKF-2026-0101', vSofia, spotIds['A-02'], activeShiftId, null, activeOperatorId, null,
      '/images/cars/car-suv-white.jpg', isoAgo(155), null,
      getShiftTypeForDate(new Date(isoAgo(155)), 6, 18), 'PARKED',
      0, 0, 0, 0, 0, 'Ingreso sin rasguños. Cliente frecuente.', isoAgo(155), isoAgo(155)
    );

    insertSession.run(
      'PKF-2026-0102', vMateo, spotIds['A-04'], activeShiftId, null, activeOperatorId, null,
      '/images/cars/car-sedan-red.jpg', isoAgo(72), null,
      getShiftTypeForDate(new Date(isoAgo(72)), 6, 18), 'PARKED',
      0, 0, 0, 0, 0, 'Espejos plegados al ingresar.', isoAgo(72), isoAgo(72)
    );

    insertSession.run(
      'PKF-2026-0103', vValentina, spotIds['C-01'], activeShiftId, null, activeOperatorId, null,
      '/images/cars/car-ev-blue.jpg', isoAgo(48), null,
      getShiftTypeForDate(new Date(isoAgo(48)), 6, 18), 'PARKED',
      0, 0, 0, 0, 0, 'Conectado a estación de carga EV #1.', isoAgo(48), isoAgo(48)
    );

    insertSession.run(
      'PKF-2026-0104', vDiego, spotIds['B-02'], activeShiftId, null, activeOperatorId, null,
      '/images/cars/car-pickup-black.jpg', isoAgo(210), null,
      getShiftTypeForDate(new Date(isoAgo(210)), 6, 18), 'PARKED',
      0, 0, 0, 0, 0, 'Camioneta doble cabina estacionada en reversa.', isoAgo(210), isoAgo(210)
    );

    // Cross-shift (Night + Day) parked car!
    insertSession.run(
      'PKF-2026-0098', vCamila, spotIds['B-05'], prevShiftId, null, prevOperatorId, null,
      '/images/cars/car-hatchback-silver.jpg', isoAgo(13 * 60), null,
      getShiftTypeForDate(new Date(isoAgo(13 * 60)), 6, 18), 'PARKED',
      0, 0, 0, 0, 0, 'Estadía mixta (turno nocturno + diurno).', isoAgo(13 * 60), isoAgo(13 * 60)
    );

    // Paid & awaiting gate exit
    const paidSessionId = Number(
      insertSession.run(
        'PKF-2026-0105', vSebastian, spotIds['A-06'], activeShiftId, null, activeOperatorId, null,
        '/images/cars/car-coupe-gray.jpg', isoAgo(190), null,
        getShiftTypeForDate(new Date(isoAgo(190)), 6, 18), 'PAID',
        190, 0, 11.38, 0, 11.38, 'Pagado con tarjeta, listo para salida.', isoAgo(190), isoAgo(5)
      ).lastInsertRowid
    );

    insertPayment.run(
      'REC-2026-0105', paidSessionId, activeShiftId, activeOperatorId, 11.38, 'CARD', isoAgo(5), 'POS-88421'
    );

    // Completed Historical Sessions
    const hist1 = Number(
      insertSession.run(
        'PKF-2026-0091', vSofia, spotIds['A-01'], prevShiftId, prevShiftId, prevOperatorId, prevOperatorId,
        '/images/cars/car-suv-white.jpg', isoAgo(27 * 60), isoAgo(24 * 60),
        prevShiftType, 'COMPLETED',
        0, 180, 0, 8.25, 8.25, 'Salida verificada con recibo digital.', isoAgo(27 * 60), isoAgo(24 * 60)
      ).lastInsertRowid
    );
    insertPayment.run(
      'REC-2026-0091', hist1, prevShiftId, prevOperatorId, 8.25, 'QR_DIGITAL', isoAgo(24 * 60), 'QR-99104'
    );

    const hist2 = Number(
      insertSession.run(
        'PKF-2026-0095', vElena, spotIds['B-03'], prevShiftId, prevShiftId, prevOperatorId, prevOperatorId,
        '/images/cars/car-sedan-red.jpg', isoAgo(15 * 60), isoAgo(9 * 60),
        prevShiftType, 'COMPLETED',
        0, 360, 0, 13.5, 13.5, 'Pago en efectivo turno anterior.', isoAgo(15 * 60), isoAgo(9 * 60)
      ).lastInsertRowid
    );
    insertPayment.run(
      'REC-2026-0095', hist2, prevShiftId, prevOperatorId, 13.5, 'CASH', isoAgo(9 * 60), 'EF-44102'
    );

    const hist3 = Number(
      insertSession.run(
        'PKF-2026-0099', vElena, spotIds['B-04'], activeShiftId, activeShiftId, activeOperatorId, activeOperatorId,
        '/images/cars/car-sedan-red.jpg', isoAgo(240), isoAgo(35),
        currentShiftType, 'COMPLETED',
        205, 0, 14.25, 0, 14.25, 'Cobro rápido en caja.', isoAgo(240), isoAgo(35)
      ).lastInsertRowid
    );
    insertPayment.run(
      'REC-2026-0099', hist3, activeShiftId, activeOperatorId, 14.25, 'CASH', isoAgo(35), 'EF-55209'
    );

    // 7. Seed Initial Audit Log
    db.prepare(`
      INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      adminId,
      'SYSTEM_INITIALIZED',
      'SHIFT',
      String(activeShiftId),
      JSON.stringify({ spotsCount: 24, activeShiftType: currentShiftType }),
      nowIso
    );

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
