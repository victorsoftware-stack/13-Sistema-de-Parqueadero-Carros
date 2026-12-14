import type {
  AuditLogEntry,
  DashboardSnapshot,
  Locale,
  ParkingSessionDetail,
  PaymentMethod,
  PublicUser,
  Role,
  ShiftRecord,
  ShiftType,
  SpotType,
  TariffConfig,
  UserRecord,
  VehicleType,
} from '../../domain/types.ts';
import { isPostgresConfigured } from '../db/postgres.ts';
import * as pgRepo from './postgres-repository.ts';
import * as sqliteRepo from './parking-repository.ts';

export async function getUserRecordByEmail(email: string): Promise<UserRecord | null> {
  return isPostgresConfigured()
    ? pgRepo.pgGetUserRecordByEmail(email)
    : sqliteRepo.getUserRecordByEmail(email);
}

export async function getUserById(id: number): Promise<PublicUser | null> {
  return isPostgresConfigured()
    ? pgRepo.pgGetUserById(id)
    : sqliteRepo.getUserById(id);
}

export async function listUsers(): Promise<PublicUser[]> {
  return isPostgresConfigured() ? pgRepo.pgListUsers() : sqliteRepo.listUsers();
}

export async function createUserRecord(input: {
  email: string;
  passwordHash: string;
  fullName: string;
  phone: string;
  documentId: string;
  role: Role;
  preferredLocale: Locale;
  actorId: number | null;
}): Promise<PublicUser> {
  return isPostgresConfigured()
    ? pgRepo.pgCreateUserRecord(input)
    : sqliteRepo.createUserRecord(input);
}

export async function toggleUserActive(
  userId: number,
  isActive: boolean,
  actorId: number
): Promise<PublicUser> {
  return isPostgresConfigured()
    ? pgRepo.pgToggleUserActive(userId, isActive, actorId)
    : sqliteRepo.toggleUserActive(userId, isActive, actorId);
}

export async function updateUserLocale(userId: number, locale: Locale): Promise<void> {
  if (isPostgresConfigured()) {
    await pgRepo.pgUpdateUserLocale(userId, locale);
  } else {
    sqliteRepo.updateUserLocale(userId, locale);
  }
}

export async function listTariffs(): Promise<TariffConfig[]> {
  return isPostgresConfigured() ? pgRepo.pgListTariffs() : sqliteRepo.listTariffs();
}

export async function updateTariffConfig(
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
  return isPostgresConfigured()
    ? pgRepo.pgUpdateTariffConfig(vehicleType, patch, actorId)
    : sqliteRepo.updateTariffConfig(vehicleType, patch, actorId);
}

export async function getActiveShift(): Promise<ShiftRecord | null> {
  return isPostgresConfigured() ? pgRepo.pgGetActiveShift() : sqliteRepo.getActiveShift();
}

export async function listShifts(limit = 20): Promise<ShiftRecord[]> {
  return isPostgresConfigured() ? pgRepo.pgListShifts(limit) : sqliteRepo.listShifts(limit);
}

export async function closeAndOpenShift(input: {
  nextShiftType: ShiftType;
  operatorId: number;
  closingCash?: number;
  openingCash: number;
  handoverNotes?: string;
  actorId: number;
}): Promise<ShiftRecord> {
  return isPostgresConfigured()
    ? pgRepo.pgCloseAndOpenShift(input)
    : sqliteRepo.closeAndOpenShift(input);
}

export async function updateSpotStatus(
  spotId: number,
  status: 'AVAILABLE' | 'RESERVED' | 'MAINTENANCE',
  notes: string | null,
  actorId: number
): Promise<void> {
  if (isPostgresConfigured()) {
    await pgRepo.pgUpdateSpotStatus(spotId, status, notes, actorId);
  } else {
    sqliteRepo.updateSpotStatus(spotId, status, notes, actorId);
  }
}

export async function createParkingSpot(input: {
  code: string;
  zone: 'A' | 'B' | 'C';
  floorLevel: number;
  spotType: SpotType;
  notes?: string;
  actorId: number;
}): Promise<number> {
  return isPostgresConfigured()
    ? pgRepo.pgCreateParkingSpot(input)
    : sqliteRepo.createParkingSpot(input);
}

export async function getSessionDetailById(
  sessionId: number
): Promise<ParkingSessionDetail | null> {
  return isPostgresConfigured()
    ? pgRepo.pgGetSessionDetailById(sessionId)
    : sqliteRepo.getSessionDetailById(sessionId);
}

export async function lookupSessionsByPlate(plateRaw: string): Promise<ParkingSessionDetail[]> {
  return isPostgresConfigured()
    ? pgRepo.pgLookupSessionsByPlate(plateRaw)
    : sqliteRepo.lookupSessionsByPlate(plateRaw);
}

export async function lookupSessionByQrOrCode(
  rawCode: string
): Promise<ParkingSessionDetail | null> {
  return isPostgresConfigured()
    ? pgRepo.pgLookupSessionByQrOrCode(rawCode)
    : sqliteRepo.lookupSessionByQrOrCode(rawCode);
}

export async function listSessions(filters?: {
  activeOnly?: boolean;
  historyOnly?: boolean;
  ownerUserId?: number;
  ownerEmail?: string;
  query?: string;
  shiftType?: ShiftType;
  limit?: number;
}): Promise<ParkingSessionDetail[]> {
  return isPostgresConfigured()
    ? pgRepo.pgListSessions(filters)
    : sqliteRepo.listSessions(filters);
}

export async function checkInVehicle(input: {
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
  return isPostgresConfigured()
    ? pgRepo.pgCheckInVehicle(input)
    : sqliteRepo.checkInVehicle(input);
}

export async function processSessionPayment(input: {
  sessionId: number;
  method: PaymentMethod;
  referenceCode?: string;
  checkoutNow: boolean;
  actorId: number;
}): Promise<ParkingSessionDetail> {
  return isPostgresConfigured()
    ? pgRepo.pgProcessSessionPayment(input)
    : sqliteRepo.processSessionPayment(input);
}

export async function completeSessionExit(
  sessionId: number,
  actorId: number
): Promise<ParkingSessionDetail> {
  return isPostgresConfigured()
    ? pgRepo.pgCompleteSessionExit(sessionId, actorId)
    : sqliteRepo.completeSessionExit(sessionId, actorId);
}

export async function logAudit(
  actorId: number | null,
  action: string,
  entityType: string,
  entityId: string,
  metadata: Record<string, unknown>
): Promise<void> {
  if (isPostgresConfigured()) {
    await pgRepo.pgLogAudit(actorId, action, entityType, entityId, metadata);
  } else {
    sqliteRepo.logAudit(actorId, action, entityType, entityId, metadata);
  }
}

export async function listAuditLogs(limit = 30): Promise<AuditLogEntry[]> {
  return isPostgresConfigured()
    ? pgRepo.pgListAuditLogs(limit)
    : sqliteRepo.listAuditLogs(limit);
}

export async function getDashboardSnapshot(user: PublicUser): Promise<DashboardSnapshot> {
  return isPostgresConfigured()
    ? pgRepo.pgGetDashboardSnapshot(user)
    : sqliteRepo.getDashboardSnapshot(user);
}
