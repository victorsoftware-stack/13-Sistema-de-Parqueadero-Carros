import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateParkingFee,
  getShiftTypeForDate,
  normalizePlate,
} from '../src/domain/tariff-engine.ts';
import { hasPermission } from '../src/domain/rbac.ts';
import type { TariffConfig } from '../src/domain/types.ts';

const SAMPLE_TARIFF: TariffConfig = {
  id: 1,
  vehicleType: 'SUV',
  dayHourlyRate: 4.0,
  nightHourlyRate: 2.0,
  nightFlatCap: 10.0,
  graceMinutes: 15,
  billingIncrementMinutes: 15,
  dayStartHour: 6,
  nightStartHour: 18,
  currencyCode: 'USD',
  updatedAt: new Date().toISOString(),
};

describe('ParkFlow Domain: Tariff Engine (Day & Night Shifts)', () => {
  it('normalizes license plates cleanly', () => {
    assert.equal(normalizePlate('  klm-482 '), 'KLM-482');
    assert.equal(normalizePlate('abc--123!@#'), 'ABC-123');
  });

  it('identifies DAY (06:00-17:59) vs NIGHT (18:00-05:59) shifts', () => {
    assert.equal(getShiftTypeForDate(new Date(2026, 11, 14, 9, 0)), 'DAY');
    assert.equal(getShiftTypeForDate(new Date(2026, 11, 14, 17, 59)), 'DAY');
    assert.equal(getShiftTypeForDate(new Date(2026, 11, 14, 18, 0)), 'NIGHT');
    assert.equal(getShiftTypeForDate(new Date(2026, 11, 14, 2, 30)), 'NIGHT');
  });

  it('applies free grace period when stay is within graceMinutes', () => {
    const entry = new Date(2026, 11, 14, 10, 0);
    const exit = new Date(2026, 11, 14, 10, 12);
    const quote = calculateParkingFee(entry, exit, SAMPLE_TARIFF);
    assert.equal(quote.graceApplied, true);
    assert.equal(quote.totalAmount, 0);
  });

  it('splits mixed Day + Night stay accurately', () => {
    // 16:00 -> 20:00 = 2h DAY ($8.00) + 2h NIGHT ($4.00) = $12.00
    const entry = new Date(2026, 11, 14, 16, 0);
    const exit = new Date(2026, 11, 14, 20, 0);
    const quote = calculateParkingFee(entry, exit, SAMPLE_TARIFF);
    assert.equal(quote.dayMinutes, 120);
    assert.equal(quote.nightMinutes, 120);
    assert.equal(quote.dayAmount, 8.0);
    assert.equal(quote.nightAmount, 4.0);
    assert.equal(quote.totalAmount, 12.0);
    assert.equal(quote.nightCapApplied, false);
  });

  it('enforces overnight flat cap on long night stays', () => {
    // 19:00 -> next day 05:00 = 10h NIGHT = $20 raw -> capped at $10.00
    const entry = new Date(2026, 11, 14, 19, 0);
    const exit = new Date(2026, 11, 15, 5, 0);
    const quote = calculateParkingFee(entry, exit, SAMPLE_TARIFF);
    assert.equal(quote.dayMinutes, 0);
    assert.equal(quote.nightMinutes, 600);
    assert.equal(quote.nightCapApplied, true);
    assert.equal(quote.nightAmount, 10.0);
    assert.equal(quote.totalAmount, 10.0);
  });
});

describe('ParkFlow Domain: RBAC Matrix', () => {
  it('enforces strict separation between ADMIN, OPERATOR, and CUSTOMER', () => {
    assert.equal(hasPermission('ADMIN', 'users:manage'), true);
    assert.equal(hasPermission('ADMIN', 'tariffs:manage'), true);

    assert.equal(hasPermission('OPERATOR', 'sessions:checkin'), true);
    assert.equal(hasPermission('OPERATOR', 'shifts:manage'), true);
    assert.equal(hasPermission('OPERATOR', 'users:manage'), false);
    assert.equal(hasPermission('OPERATOR', 'tariffs:manage'), false);

    assert.equal(hasPermission('CUSTOMER', 'sessions:read_own'), true);
    assert.equal(hasPermission('CUSTOMER', 'sessions:pay_own'), true);
    assert.equal(hasPermission('CUSTOMER', 'sessions:checkin'), false);
    assert.equal(hasPermission('CUSTOMER', 'shifts:manage'), false);
  });
});

describe('ParkFlow Infrastructure: SQLite ACID Repository Flow', () => {
  beforeEach(() => {
    process.env.PARKFLOW_DB_PATH = ':memory:';
  });

  it('handles full check-in, double-booking guard, payment, checkout, and shift switch', async () => {
    const sqlite = await import('../src/infrastructure/db/sqlite.ts');
    const repo = await import('../src/infrastructure/repositories/parking-repository.ts');
    sqlite.resetDbForTests();

    const admin = repo.getUserRecordByEmail('admin@parkflow.app');
    assert.ok(admin, 'Seeded admin user should exist');

    const snapshotBefore = repo.getDashboardSnapshot({
      id: admin.id,
      email: admin.email,
      fullName: admin.fullName,
      phone: admin.phone,
      documentId: admin.documentId,
      role: admin.role,
      preferredLocale: admin.preferredLocale,
      isActive: admin.isActive,
      createdAt: admin.createdAt,
      updatedAt: admin.updatedAt,
    });

    const freeSpot = snapshotBefore.spots.find((s) => s.status === 'AVAILABLE');
    assert.ok(freeSpot, 'Should have an available spot');

    // 1. Check-in new arriving car with inspection checklist
    const checkedIn = repo.checkInVehicle({
      plate: 'TST-999',
      brand: 'Kia',
      model: 'Sportage',
      color: 'White',
      vehicleType: 'SUV',
      photoUrl: '/images/cars/car-suv-white.jpg',
      ownerFullName: 'Prueba Usuario',
      ownerDocumentId: 'CC-99887766',
      ownerPhone: '+57 300 000 9999',
      spotId: freeSpot.id,
      inspectionChecklist: ['FRONT_SCRATCH', 'GLASS_OK'],
      actorId: admin.id,
    });

    assert.equal(checkedIn.vehicle.plate, 'TST-999');
    assert.equal(checkedIn.status, 'PARKED');
    assert.deepEqual(checkedIn.inspectionChecklist, ['FRONT_SCRATCH', 'GLASS_OK']);

    // 2. Reject duplicate plate
    const anotherFreeSpot = snapshotBefore.spots.find(
      (s) => s.status === 'AVAILABLE' && s.id !== freeSpot.id
    );
    assert.ok(anotherFreeSpot);
    assert.throws(() => {
      repo.checkInVehicle({
        plate: 'TST-999',
        brand: 'Kia',
        model: 'Sportage',
        color: 'White',
        vehicleType: 'SUV',
        photoUrl: '/images/cars/car-suv-white.jpg',
        ownerFullName: 'Prueba Usuario',
        ownerDocumentId: 'CC-99887766',
        ownerPhone: '+57 300 000 9999',
        spotId: anotherFreeSpot.id,
        actorId: admin.id,
      });
    }, /VEHICLE_ALREADY_PARKED/);

    // 3. Process payment & verify QR lookup
    const paid = repo.processSessionPayment({
      sessionId: checkedIn.id,
      method: 'CARD',
      checkoutNow: true,
      actorId: admin.id,
    });
    assert.equal(paid.status, 'COMPLETED');
    assert.ok(paid.payment?.receiptNumber.startsWith('REC-'));

    const scanned = repo.lookupSessionByQrOrCode(
      `${paid.payment!.receiptNumber}|TST-999|${paid.payment!.amount}`
    );
    assert.ok(scanned);
    assert.equal(scanned.id, paid.id);

    // 3b. Rate limiter enforcement
    const rlMod = await import('../src/infrastructure/security/rate-limit.ts');
    assert.equal(rlMod.checkRateLimit('test-key', 2, 60_000).allowed, true);
    assert.equal(rlMod.checkRateLimit('test-key', 2, 60_000).allowed, true);
    assert.equal(rlMod.checkRateLimit('test-key', 2, 60_000).allowed, false);

    // 4. Switch active shift atomically
    const currentShift = repo.getActiveShift();
    assert.ok(currentShift);
    const nextType = currentShift.shiftType === 'DAY' ? 'NIGHT' : 'DAY';
    const switched = repo.closeAndOpenShift({
      nextShiftType: nextType,
      operatorId: admin.id,
      closingCash: currentShift.expectedCash,
      openingCash: 150,
      handoverNotes: 'Automated test handover',
      actorId: admin.id,
    });
    assert.equal(switched.shiftType, nextType);
    assert.equal(switched.status, 'OPEN');
  });
});
