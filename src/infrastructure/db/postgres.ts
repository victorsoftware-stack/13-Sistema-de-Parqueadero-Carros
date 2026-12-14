import crypto from 'node:crypto';
import { Pool } from 'pg';
import { attachDatabasePool } from '@vercel/functions';
import { getShiftTypeForDate } from '../../domain/tariff-engine.ts';

let poolInstance: Pool | null = null;
let readyPromise: Promise<void> | null = null;

function hashSeedPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function isPostgresConfigured(): boolean {
  return Boolean(
    process.env.DATABASE_URL && process.env.PARKFLOW_DB_PATH !== ':memory:'
  );
}

export function getPgPool(): Pool {
  if (!poolInstance) {
    const connectionString =
      process.env.DATABASE_URL_POOLED ?? process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error('DATABASE_URL is not configured');
    }
    poolInstance = new Pool({
      connectionString,
      max: 10,
      idleTimeoutMillis: 20_000,
      connectionTimeoutMillis: 10_000,
    });
    try {
      attachDatabasePool(poolInstance);
    } catch {
      // Safe no-op outside Vercel Fluid Compute
    }
  }
  return poolInstance;
}

export async function ensurePgReady(): Promise<Pool> {
  const pool = getPgPool();
  if (!readyPromise) {
    readyPromise = initAndSeedPg(pool).catch((err) => {
      readyPromise = null;
      throw err;
    });
  }
  await readyPromise;
  return pool;
}

async function initAndSeedPg(pool: Pool): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS users (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        full_name TEXT NOT NULL,
        phone TEXT NOT NULL,
        document_id TEXT NOT NULL UNIQUE,
        role TEXT NOT NULL CHECK (role IN ('ADMIN', 'OPERATOR', 'CUSTOMER')),
        preferred_locale TEXT NOT NULL DEFAULT 'es' CHECK (preferred_locale IN ('es', 'en')),
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS tariff_configs (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        vehicle_type TEXT NOT NULL UNIQUE CHECK (vehicle_type IN ('SEDAN', 'SUV', 'PICKUP', 'HATCHBACK', 'EV', 'MOTORCYCLE')),
        day_hourly_rate NUMERIC(12,2) NOT NULL CHECK (day_hourly_rate >= 0),
        night_hourly_rate NUMERIC(12,2) NOT NULL CHECK (night_hourly_rate >= 0),
        night_flat_cap NUMERIC(12,2) CHECK (night_flat_cap IS NULL OR night_flat_cap >= 0),
        grace_minutes INTEGER NOT NULL DEFAULT 15 CHECK (grace_minutes >= 0),
        billing_increment_minutes INTEGER NOT NULL DEFAULT 15 CHECK (billing_increment_minutes IN (1, 15, 30, 60)),
        day_start_hour SMALLINT NOT NULL DEFAULT 6 CHECK (day_start_hour BETWEEN 0 AND 23),
        night_start_hour SMALLINT NOT NULL DEFAULT 18 CHECK (night_start_hour BETWEEN 0 AND 23),
        currency_code TEXT NOT NULL DEFAULT 'USD',
        updated_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS shifts (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        shift_type TEXT NOT NULL CHECK (shift_type IN ('DAY', 'NIGHT')),
        operator_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        closed_at TIMESTAMPTZ,
        opening_cash NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (opening_cash >= 0),
        closing_cash NUMERIC(12,2) CHECK (closing_cash IS NULL OR closing_cash >= 0),
        expected_cash NUMERIC(12,2) NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED')),
        handover_notes TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE UNIQUE INDEX IF NOT EXISTS shifts_single_open_idx
        ON shifts (status) WHERE status = 'OPEN';

      CREATE TABLE IF NOT EXISTS parking_spots (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        zone TEXT NOT NULL CHECK (zone IN ('A', 'B', 'C')),
        zone_label_es TEXT NOT NULL,
        zone_label_en TEXT NOT NULL,
        floor_level SMALLINT NOT NULL DEFAULT 1,
        spot_type TEXT NOT NULL CHECK (spot_type IN ('STANDARD', 'COVERED', 'EV', 'VIP', 'ACCESSIBLE')),
        status TEXT NOT NULL DEFAULT 'AVAILABLE' CHECK (status IN ('AVAILABLE', 'OCCUPIED', 'RESERVED', 'MAINTENANCE')),
        notes TEXT,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS vehicle_owners (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
        full_name TEXT NOT NULL,
        document_id TEXT NOT NULL,
        phone TEXT NOT NULL,
        email TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS vehicle_owners_user_idx ON vehicle_owners (user_id);
      CREATE INDEX IF NOT EXISTS vehicle_owners_doc_idx ON vehicle_owners (document_id);

      CREATE TABLE IF NOT EXISTS vehicles (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        plate TEXT NOT NULL UNIQUE,
        owner_id BIGINT NOT NULL REFERENCES vehicle_owners(id) ON DELETE RESTRICT,
        brand TEXT NOT NULL,
        model TEXT NOT NULL,
        color TEXT NOT NULL,
        vehicle_type TEXT NOT NULL CHECK (vehicle_type IN ('SEDAN', 'SUV', 'PICKUP', 'HATCHBACK', 'EV', 'MOTORCYCLE')),
        image_url TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS vehicles_owner_idx ON vehicles (owner_id);

      CREATE TABLE IF NOT EXISTS parking_sessions (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        ticket_code TEXT NOT NULL UNIQUE,
        vehicle_id BIGINT NOT NULL REFERENCES vehicles(id) ON DELETE RESTRICT,
        spot_id BIGINT NOT NULL REFERENCES parking_spots(id) ON DELETE RESTRICT,
        entry_shift_id BIGINT NOT NULL REFERENCES shifts(id) ON DELETE RESTRICT,
        exit_shift_id BIGINT REFERENCES shifts(id) ON DELETE RESTRICT,
        checked_in_by BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        checked_out_by BIGINT REFERENCES users(id) ON DELETE RESTRICT,
        entry_photo_url TEXT NOT NULL,
        entry_time TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        exit_time TIMESTAMPTZ,
        entry_shift_type TEXT NOT NULL CHECK (entry_shift_type IN ('DAY', 'NIGHT')),
        status TEXT NOT NULL DEFAULT 'PARKED' CHECK (status IN ('PARKED', 'PAID', 'COMPLETED', 'CANCELLED')),
        day_minutes INTEGER NOT NULL DEFAULT 0,
        night_minutes INTEGER NOT NULL DEFAULT 0,
        day_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
        night_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
        total_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
        notes TEXT,
        inspection_checklist JSONB NOT NULL DEFAULT '[]'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      ALTER TABLE parking_sessions
        ADD COLUMN IF NOT EXISTS inspection_checklist JSONB NOT NULL DEFAULT '[]'::jsonb;

      CREATE UNIQUE INDEX IF NOT EXISTS parking_sessions_one_active_vehicle_idx
        ON parking_sessions (vehicle_id) WHERE status IN ('PARKED', 'PAID');

      CREATE UNIQUE INDEX IF NOT EXISTS parking_sessions_one_active_spot_idx
        ON parking_sessions (spot_id) WHERE status IN ('PARKED', 'PAID');

      CREATE INDEX IF NOT EXISTS parking_sessions_status_entry_idx
        ON parking_sessions (status, entry_time DESC);

      CREATE TABLE IF NOT EXISTS payments (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        receipt_number TEXT NOT NULL UNIQUE,
        session_id BIGINT NOT NULL REFERENCES parking_sessions(id) ON DELETE RESTRICT,
        shift_id BIGINT NOT NULL REFERENCES shifts(id) ON DELETE RESTRICT,
        processed_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
        amount NUMERIC(12,2) NOT NULL CHECK (amount >= 0),
        currency_code TEXT NOT NULL DEFAULT 'USD',
        method TEXT NOT NULL CHECK (method IN ('CASH', 'CARD', 'TRANSFER', 'QR_DIGITAL')),
        payment_status TEXT NOT NULL DEFAULT 'COMPLETED' CHECK (payment_status IN ('COMPLETED', 'REFUNDED')),
        paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        reference_code TEXT
      );

      CREATE INDEX IF NOT EXISTS payments_session_idx ON payments (session_id);
      CREATE INDEX IF NOT EXISTS payments_shift_idx ON payments (shift_id);

      CREATE TABLE IF NOT EXISTS audit_logs (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        actor_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
        action TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // Seed once using transaction + advisory lock to prevent concurrent cold-start double-seed
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(77412901)');
    const { rows } = await client.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM users');
    if (Number(rows[0]?.count ?? '0') > 0) {
      await client.query('COMMIT');
      return;
    }

    const now = new Date();
    const isoAgo = (minutesAgo: number) =>
      new Date(now.getTime() - minutesAgo * 60_000).toISOString();
    const nowIso = now.toISOString();

    const adminId = Number(
      (
        await client.query<{ id: string }>(
          `INSERT INTO users (email, password_hash, full_name, phone, document_id, role, preferred_locale, is_active, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,true,$8,$9) RETURNING id`,
          ['admin@parkflow.app', hashSeedPassword('Admin123!'), 'Carlos Mendoza', '+57 310 555 0101', 'CC-1020458901', 'ADMIN', 'es', nowIso, nowIso]
        )
      ).rows[0].id
    );

    const dayOpId = Number(
      (
        await client.query<{ id: string }>(
          `INSERT INTO users (email, password_hash, full_name, phone, document_id, role, preferred_locale, is_active, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,true,$8,$9) RETURNING id`,
          ['operador@parkflow.app', hashSeedPassword('Operador123!'), 'Laura Gómez', '+57 312 555 0144', 'CC-1032784112', 'OPERATOR', 'es', nowIso, nowIso]
        )
      ).rows[0].id
    );

    const nightOpId = Number(
      (
        await client.query<{ id: string }>(
          `INSERT INTO users (email, password_hash, full_name, phone, document_id, role, preferred_locale, is_active, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,true,$8,$9) RETURNING id`,
          ['noche@parkflow.app', hashSeedPassword('Noche123!'), 'Andrés Vargas', '+57 315 555 0198', 'CC-1019334520', 'OPERATOR', 'en', nowIso, nowIso]
        )
      ).rows[0].id
    );

    const customerId = Number(
      (
        await client.query<{ id: string }>(
          `INSERT INTO users (email, password_hash, full_name, phone, document_id, role, preferred_locale, is_active, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,true,$8,$9) RETURNING id`,
          ['cliente@parkflow.app', hashSeedPassword('Cliente123!'), 'Sofía Ramírez', '+57 300 555 0177', 'CC-1045992310', 'CUSTOMER', 'es', nowIso, nowIso]
        )
      ).rows[0].id
    );

    const tariffsData: Array<[string, number, number, number | null, number, number]> = [
      ['SEDAN', 3.5, 2.25, 14.0, 15, 15],
      ['SUV', 4.5, 2.75, 16.0, 15, 15],
      ['PICKUP', 5.0, 3.0, 18.0, 15, 15],
      ['HATCHBACK', 3.0, 2.0, 12.0, 15, 15],
      ['EV', 4.0, 2.5, 15.0, 15, 15],
      ['MOTORCYCLE', 1.75, 1.25, 7.0, 15, 15],
    ];
    for (const [type, dayRate, nightRate, nightCap, grace, inc] of tariffsData) {
      await client.query(
        `INSERT INTO tariff_configs
          (vehicle_type, day_hourly_rate, night_hourly_rate, night_flat_cap, grace_minutes, billing_increment_minutes, day_start_hour, night_start_hour, currency_code, updated_by, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,6,18,'USD',$7,$8)`,
        [type, dayRate, nightRate, nightCap, grace, inc, adminId, nowIso]
      );
    }

    const currentShiftType = getShiftTypeForDate(now, 6, 18);
    const prevShiftType = currentShiftType === 'DAY' ? 'NIGHT' : 'DAY';
    const prevOperatorId = prevShiftType === 'NIGHT' ? nightOpId : dayOpId;
    const activeOperatorId = currentShiftType === 'DAY' ? dayOpId : nightOpId;

    const prevShiftId = Number(
      (
        await client.query<{ id: string }>(
          `INSERT INTO shifts (shift_type, operator_id, opened_at, closed_at, opening_cash, closing_cash, expected_cash, status, handover_notes, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,'CLOSED',$8,$9) RETURNING id`,
          [prevShiftType, prevOperatorId, isoAgo(16 * 60), isoAgo(4 * 60), 100.0, 118.5, 118.5, 'Cierre sin novedades. Vehículo GLF-624 permaneció en estadía nocturna en celda B-05.', isoAgo(16 * 60)]
        )
      ).rows[0].id
    );

    const activeShiftId = Number(
      (
        await client.query<{ id: string }>(
          `INSERT INTO shifts (shift_type, operator_id, opened_at, closed_at, opening_cash, closing_cash, expected_cash, status, handover_notes, created_at)
           VALUES ($1,$2,$3,NULL,$4,NULL,$5,'OPEN',$6,$7) RETURNING id`,
          [currentShiftType, activeOperatorId, isoAgo(4 * 60), 120.0, 134.25, 'Turno activo operando con normalidad en zonas A, B y C.', isoAgo(4 * 60)]
        )
      ).rows[0].id
    );

    const spotIds: Record<string, number> = {};
    const spotSpecs: Array<[string, 'A' | 'B' | 'C', string, string, number, string, string, string | null]> = [
      ['A-01', 'A', 'Zona A · Cubierta', 'Zone A · Covered', 1, 'VIP', 'AVAILABLE', null],
      ['A-02', 'A', 'Zona A · Cubierta', 'Zone A · Covered', 1, 'COVERED', 'OCCUPIED', null],
      ['A-03', 'A', 'Zona A · Cubierta', 'Zone A · Covered', 1, 'COVERED', 'AVAILABLE', null],
      ['A-04', 'A', 'Zona A · Cubierta', 'Zone A · Covered', 1, 'COVERED', 'OCCUPIED', null],
      ['A-05', 'A', 'Zona A · Cubierta', 'Zone A · Covered', 1, 'ACCESSIBLE', 'AVAILABLE', 'Acceso prioritario'],
      ['A-06', 'A', 'Zona A · Cubierta', 'Zone A · Covered', 1, 'VIP', 'OCCUPIED', null],
      ['A-07', 'A', 'Zona A · Cubierta', 'Zone A · Covered', 1, 'COVERED', 'AVAILABLE', null],
      ['A-08', 'A', 'Zona A · Cubierta', 'Zone A · Covered', 1, 'VIP', 'RESERVED', 'Reserva mensual ejecutiva'],
      ['B-01', 'B', 'Zona B · Estándar', 'Zone B · Standard', 1, 'STANDARD', 'AVAILABLE', null],
      ['B-02', 'B', 'Zona B · Estándar', 'Zone B · Standard', 1, 'STANDARD', 'OCCUPIED', null],
      ['B-03', 'B', 'Zona B · Estándar', 'Zone B · Standard', 1, 'STANDARD', 'AVAILABLE', null],
      ['B-04', 'B', 'Zona B · Estándar', 'Zone B · Standard', 1, 'STANDARD', 'AVAILABLE', null],
      ['B-05', 'B', 'Zona B · Estándar', 'Zone B · Standard', 1, 'STANDARD', 'OCCUPIED', null],
      ['B-06', 'B', 'Zona B · Estándar', 'Zone B · Standard', 1, 'STANDARD', 'AVAILABLE', null],
      ['B-07', 'B', 'Zona B · Estándar', 'Zone B · Standard', 1, 'STANDARD', 'AVAILABLE', null],
      ['B-08', 'B', 'Zona B · Estándar', 'Zone B · Standard', 1, 'STANDARD', 'MAINTENANCE', 'Pintura de señalización'],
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
      const r = await client.query<{ id: string }>(
        `INSERT INTO parking_spots (code, zone, zone_label_es, zone_label_en, floor_level, spot_type, status, notes, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [...s, nowIso]
      );
      spotIds[s[0]] = Number(r.rows[0].id);
    }

    const insertOwner = async (uid: number | null, name: string, doc: string, phone: string, email: string) =>
      Number(
        (
          await client.query<{ id: string }>(
            `INSERT INTO vehicle_owners (user_id, full_name, document_id, phone, email, created_at, updated_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
            [uid, name, doc, phone, email, nowIso, nowIso]
          )
        ).rows[0].id
      );

    const insertVehicle = async (plate: string, oid: number, brand: string, model: string, color: string, type: string, img: string) =>
      Number(
        (
          await client.query<{ id: string }>(
            `INSERT INTO vehicles (plate, owner_id, brand, model, color, vehicle_type, image_url, created_at, updated_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
            [plate, oid, brand, model, color, type, img, nowIso, nowIso]
          )
        ).rows[0].id
      );

    const oSofia = await insertOwner(customerId, 'Sofía Ramírez', 'CC-1045992310', '+57 300 555 0177', 'cliente@parkflow.app');
    const oMateo = await insertOwner(null, 'Mateo Castillo', 'CC-1088441209', '+57 318 402 8891', 'mateo.castillo@mail.com');
    const oVal = await insertOwner(null, 'Valentina Herrera', 'CC-1052778391', '+57 311 290 4412', 'v.herrera@mail.com');
    const oDiego = await insertOwner(null, 'Diego Morales', 'CC-1015663021', '+57 314 780 1122', 'diego.morales@mail.com');
    const oCamila = await insertOwner(null, 'Camila Duarte', 'CC-1022901843', '+57 316 540 9980', 'camila.duarte@mail.com');
    const oSeb = await insertOwner(null, 'Sebastián Rojas', 'CC-1030119044', '+57 320 887 6655', 's.rojas@mail.com');
    const oElena = await insertOwner(null, 'Elena Navarro', 'CC-1099234512', '+57 301 667 3409', 'elena.n@mail.com');

    const vSofia = await insertVehicle('KLM-482', oSofia, 'Toyota', 'RAV4 Hybrid', 'Blanco Perla', 'SUV', '/images/cars/car-suv-white.jpg');
    const vMateo = await insertVehicle('RDM-905', oMateo, 'Mazda', '3 Grand Touring', 'Rojo Carmesí', 'SEDAN', '/images/cars/car-sedan-red.jpg');
    const vVal = await insertVehicle('EVX-710', oVal, 'Hyundai', 'IONIQ 5', 'Gris Cibernético', 'EV', '/images/cars/car-ev-blue.jpg');
    const vDiego = await insertVehicle('TRK-318', oDiego, 'Ford', 'Ranger Wildtrak', 'Negro Obsidiana', 'PICKUP', '/images/cars/car-pickup-black.jpg');
    const vCamila = await insertVehicle('GLF-624', oCamila, 'Volkswagen', 'Golf TSI', 'Plata Metálico', 'HATCHBACK', '/images/cars/car-hatchback-silver.jpg');
    const vSeb = await insertVehicle('BMW-770', oSeb, 'BMW', 'M340i', 'Gris Grafito', 'SEDAN', '/images/cars/car-coupe-gray.jpg');
    const vElena = await insertVehicle('HND-204', oElena, 'Honda', 'Civic Touring', 'Rojo', 'SEDAN', '/images/cars/car-sedan-red.jpg');

    const insertSession = async (vals: unknown[]) =>
      Number(
        (
          await client.query<{ id: string }>(
            `INSERT INTO parking_sessions
              (ticket_code, vehicle_id, spot_id, entry_shift_id, exit_shift_id, checked_in_by, checked_out_by,
               entry_photo_url, entry_time, exit_time, entry_shift_type, status,
               day_minutes, night_minutes, day_amount, night_amount, total_amount, notes, inspection_checklist, created_at, updated_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19::jsonb,$20,$21) RETURNING id`,
            vals
          )
        ).rows[0].id
      );

    await insertSession([
      'PKF-2026-0101', vSofia, spotIds['A-02'], activeShiftId, null, activeOperatorId, null,
      '/images/cars/car-suv-white.jpg', isoAgo(155), null,
      getShiftTypeForDate(new Date(isoAgo(155)), 6, 18), 'PARKED',
      0, 0, 0, 0, 0, 'Ingreso sin rasguños. Cliente frecuente.', JSON.stringify(['NO_DAMAGE']), isoAgo(155), isoAgo(155),
    ]);
    await insertSession([
      'PKF-2026-0102', vMateo, spotIds['A-04'], activeShiftId, null, activeOperatorId, null,
      '/images/cars/car-sedan-red.jpg', isoAgo(72), null,
      getShiftTypeForDate(new Date(isoAgo(72)), 6, 18), 'PARKED',
      0, 0, 0, 0, 0, 'Espejos plegados al ingresar.', JSON.stringify(['NO_DAMAGE']), isoAgo(72), isoAgo(72),
    ]);
    await insertSession([
      'PKF-2026-0103', vVal, spotIds['C-01'], activeShiftId, null, activeOperatorId, null,
      '/images/cars/car-ev-blue.jpg', isoAgo(48), null,
      getShiftTypeForDate(new Date(isoAgo(48)), 6, 18), 'PARKED',
      0, 0, 0, 0, 0, 'Conectado a estación de carga EV #1.', JSON.stringify(['NO_DAMAGE', 'EV_CABLE']), isoAgo(48), isoAgo(48),
    ]);
    await insertSession([
      'PKF-2026-0104', vDiego, spotIds['B-02'], activeShiftId, null, activeOperatorId, null,
      '/images/cars/car-pickup-black.jpg', isoAgo(210), null,
      getShiftTypeForDate(new Date(isoAgo(210)), 6, 18), 'PARKED',
      0, 0, 0, 0, 0, 'Camioneta doble cabina estacionada en reversa.', JSON.stringify(['NO_DAMAGE']), isoAgo(210), isoAgo(210),
    ]);
    await insertSession([
      'PKF-2026-0098', vCamila, spotIds['B-05'], prevShiftId, null, prevOperatorId, null,
      '/images/cars/car-hatchback-silver.jpg', isoAgo(13 * 60), null,
      getShiftTypeForDate(new Date(isoAgo(13 * 60)), 6, 18), 'PARKED',
      0, 0, 0, 0, 0, 'Estadía mixta (turno nocturno + diurno).', JSON.stringify(['BUMPER_MARK']), isoAgo(13 * 60), isoAgo(13 * 60),
    ]);

    const paidSessId = await insertSession([
      'PKF-2026-0105', vSeb, spotIds['A-06'], activeShiftId, null, activeOperatorId, null,
      '/images/cars/car-coupe-gray.jpg', isoAgo(190), null,
      getShiftTypeForDate(new Date(isoAgo(190)), 6, 18), 'PAID',
      190, 0, 11.38, 0, 11.38, 'Pagado con tarjeta, listo para salida.', JSON.stringify(['NO_DAMAGE']), isoAgo(190), isoAgo(5),
    ]);

    const insertPayment = async (rec: string, sid: number, shid: number, by: number, amt: number, method: string, at: string, ref: string) => {
      await client.query(
        `INSERT INTO payments (receipt_number, session_id, shift_id, processed_by, amount, currency_code, method, payment_status, paid_at, reference_code)
         VALUES ($1,$2,$3,$4,$5,'USD',$6,'COMPLETED',$7,$8)`,
        [rec, sid, shid, by, amt, method, at, ref]
      );
    };

    await insertPayment('REC-2026-0105', paidSessId, activeShiftId, activeOperatorId, 11.38, 'CARD', isoAgo(5), 'POS-88421');

    const hist1 = await insertSession([
      'PKF-2026-0091', vSofia, spotIds['A-01'], prevShiftId, prevShiftId, prevOperatorId, prevOperatorId,
      '/images/cars/car-suv-white.jpg', isoAgo(27 * 60), isoAgo(24 * 60),
      prevShiftType, 'COMPLETED',
      0, 180, 0, 8.25, 8.25, 'Salida verificada con recibo digital.', JSON.stringify(['NO_DAMAGE']), isoAgo(27 * 60), isoAgo(24 * 60),
    ]);
    await insertPayment('REC-2026-0091', hist1, prevShiftId, prevOperatorId, 8.25, 'QR_DIGITAL', isoAgo(24 * 60), 'QR-99104');

    const hist2 = await insertSession([
      'PKF-2026-0095', vElena, spotIds['B-03'], prevShiftId, prevShiftId, prevOperatorId, prevOperatorId,
      '/images/cars/car-sedan-red.jpg', isoAgo(15 * 60), isoAgo(9 * 60),
      prevShiftType, 'COMPLETED',
      0, 360, 0, 13.5, 13.5, 'Pago en efectivo turno anterior.', JSON.stringify(['NO_DAMAGE']), isoAgo(15 * 60), isoAgo(9 * 60),
    ]);
    await insertPayment('REC-2026-0095', hist2, prevShiftId, prevOperatorId, 13.5, 'CASH', isoAgo(9 * 60), 'EF-44102');

    const hist3 = await insertSession([
      'PKF-2026-0099', vElena, spotIds['B-04'], activeShiftId, activeShiftId, activeOperatorId, activeOperatorId,
      '/images/cars/car-sedan-red.jpg', isoAgo(240), isoAgo(35),
      currentShiftType, 'COMPLETED',
      205, 0, 14.25, 0, 14.25, 'Cobro rápido en caja.', JSON.stringify(['NO_DAMAGE']), isoAgo(240), isoAgo(35),
    ]);
    await insertPayment('REC-2026-0099', hist3, activeShiftId, activeOperatorId, 14.25, 'CASH', isoAgo(35), 'EF-55209');

    await client.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata, created_at)
       VALUES ($1, 'SYSTEM_INITIALIZED', 'SHIFT', $2, $3::jsonb, $4)`,
      [adminId, String(activeShiftId), JSON.stringify({ engine: 'postgresql-neon', spotsCount: 24, activeShiftType: currentShiftType }), nowIso]
    );

    await client.query('COMMIT');
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore
    }
    throw err;
  } finally {
    client.release();
  }
}
