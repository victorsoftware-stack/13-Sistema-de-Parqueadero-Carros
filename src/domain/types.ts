export type Role = 'ADMIN' | 'OPERATOR' | 'CUSTOMER';
export type Locale = 'es' | 'en';
export type ShiftType = 'DAY' | 'NIGHT';
export type VehicleType = 'SEDAN' | 'SUV' | 'PICKUP' | 'HATCHBACK' | 'EV' | 'MOTORCYCLE';
export type SpotType = 'STANDARD' | 'COVERED' | 'EV' | 'VIP' | 'ACCESSIBLE';
export type SpotStatus = 'AVAILABLE' | 'OCCUPIED' | 'RESERVED' | 'MAINTENANCE';
export type SessionStatus = 'PARKED' | 'PAID' | 'COMPLETED' | 'CANCELLED';
export type PaymentMethod = 'CASH' | 'CARD' | 'TRANSFER' | 'QR_DIGITAL';

export interface UserRecord {
  id: number;
  email: string;
  passwordHash: string;
  fullName: string;
  phone: string;
  documentId: string;
  role: Role;
  preferredLocale: Locale;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export type PublicUser = Omit<UserRecord, 'passwordHash'>;

export interface TariffConfig {
  id: number;
  vehicleType: VehicleType;
  dayHourlyRate: number;
  nightHourlyRate: number;
  nightFlatCap: number | null;
  graceMinutes: number;
  billingIncrementMinutes: number;
  dayStartHour: number;
  nightStartHour: number;
  currencyCode: string;
  updatedAt: string;
}

export interface ShiftRecord {
  id: number;
  shiftType: ShiftType;
  operatorId: number;
  operatorName: string;
  operatorEmail: string;
  openedAt: string;
  closedAt: string | null;
  openingCash: number;
  closingCash: number | null;
  expectedCash: number;
  status: 'OPEN' | 'CLOSED';
  handoverNotes: string | null;
  paymentsTotal: number;
  cashPaymentsTotal: number;
  digitalPaymentsTotal: number;
  checkInsCount: number;
  checkOutsCount: number;
}

export interface ParkingSpot {
  id: number;
  code: string;
  zone: 'A' | 'B' | 'C';
  zoneLabelEs: string;
  zoneLabelEn: string;
  floorLevel: number;
  spotType: SpotType;
  status: SpotStatus;
  notes: string | null;
  activeSession: ActiveSpotSessionSummary | null;
}

export interface ActiveSpotSessionSummary {
  sessionId: number;
  ticketCode: string;
  plate: string;
  brand: string;
  model: string;
  color: string;
  vehicleType: VehicleType;
  ownerName: string;
  ownerPhone: string;
  ownerDocumentId: string;
  entryPhotoUrl: string;
  entryTime: string;
  entryShiftType: ShiftType;
  status: SessionStatus;
  estimatedTotal: number;
}

export interface FeeQuote {
  totalMinutes: number;
  dayMinutes: number;
  nightMinutes: number;
  billableDayMinutes: number;
  billableNightMinutes: number;
  dayHourlyRate: number;
  nightHourlyRate: number;
  dayAmount: number;
  nightAmount: number;
  nightCapApplied: boolean;
  graceApplied: boolean;
  totalAmount: number;
  currencyCode: string;
  calculatedAt: string;
  currentShiftType: ShiftType;
}

export interface PaymentRecord {
  id: number;
  receiptNumber: string;
  sessionId: number;
  shiftId: number;
  processedBy: number | null;
  processedByName: string | null;
  amount: number;
  currencyCode: string;
  method: PaymentMethod;
  paymentStatus: 'COMPLETED' | 'REFUNDED';
  paidAt: string;
  referenceCode: string | null;
}

export interface ParkingSessionDetail {
  id: number;
  ticketCode: string;
  status: SessionStatus;
  entryTime: string;
  exitTime: string | null;
  entryShiftId: number;
  exitShiftId: number | null;
  entryShiftType: ShiftType;
  entryPhotoUrl: string;
  dayMinutes: number;
  nightMinutes: number;
  dayAmount: number;
  nightAmount: number;
  totalAmount: number;
  notes: string | null;
  inspectionChecklist: string[];
  checkedInByName: string;
  checkedOutByName: string | null;
  spot: {
    id: number;
    code: string;
    zone: 'A' | 'B' | 'C';
    zoneLabelEs: string;
    zoneLabelEn: string;
    floorLevel: number;
    spotType: SpotType;
  };
  vehicle: {
    id: number;
    plate: string;
    brand: string;
    model: string;
    color: string;
    vehicleType: VehicleType;
    imageUrl: string;
  };
  owner: {
    id: number;
    userId: number | null;
    fullName: string;
    documentId: string;
    phone: string;
    email: string | null;
  };
  payment: PaymentRecord | null;
  liveQuote: FeeQuote;
}

export interface AuditLogEntry {
  id: number;
  actorUserId: number | null;
  actorName: string | null;
  action: string;
  entityType: string;
  entityId: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface DashboardMetrics {
  totalSpots: number;
  availableSpots: number;
  occupiedSpots: number;
  reservedSpots: number;
  maintenanceSpots: number;
  occupancyRate: number;
  activeVehiclesCount: number;
  paidPendingExitCount: number;
  todayRevenue: number;
  dayShiftRevenue: number;
  nightShiftRevenue: number;
  totalCompletedToday: number;
  averageStayMinutes: number;
}

export interface DashboardSnapshot {
  user: PublicUser;
  activeShift: ShiftRecord | null;
  metrics: DashboardMetrics;
  spots: ParkingSpot[];
  activeSessions: ParkingSessionDetail[];
  recentHistory: ParkingSessionDetail[];
  tariffs: TariffConfig[];
  shifts: ShiftRecord[];
  users?: PublicUser[];
  auditLogs?: AuditLogEntry[];
}
