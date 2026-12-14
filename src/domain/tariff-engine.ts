import type { FeeQuote, ShiftType, TariffConfig } from './types';

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function normalizePlate(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .replace(/-+/g, '-');
}

export function getShiftTypeForDate(
  date: Date,
  dayStartHour = 6,
  nightStartHour = 18
): ShiftType {
  const hour = date.getHours();
  if (dayStartHour < nightStartHour) {
    return hour >= dayStartHour && hour < nightStartHour ? 'DAY' : 'NIGHT';
  }
  return hour >= dayStartHour || hour < nightStartHour ? 'DAY' : 'NIGHT';
}

function roundUpToIncrement(minutes: number, increment: number): number {
  if (minutes <= 0) return 0;
  const safeIncrement = Math.max(1, increment);
  return Math.ceil(minutes / safeIncrement) * safeIncrement;
}

/**
 * Pure deterministic fee engine supporting mixed Day Shift / Night Shift stays.
 * Splits elapsed duration cleanly across Day (e.g. 06:00-18:00) and Night (18:00-06:00)
 * windows, enforces grace periods, billing increments, and optional overnight caps.
 */
export function calculateParkingFee(
  entryDate: Date,
  exitDate: Date,
  tariff: TariffConfig
): FeeQuote {
  const startMs = entryDate.getTime();
  const endMs = Math.max(startMs, exitDate.getTime());
  const totalMinutes = Math.max(0, Math.ceil((endMs - startMs) / 60_000));
  const currentShiftType = getShiftTypeForDate(
    exitDate,
    tariff.dayStartHour,
    tariff.nightStartHour
  );

  if (totalMinutes <= tariff.graceMinutes) {
    return {
      totalMinutes,
      dayMinutes: currentShiftType === 'DAY' ? totalMinutes : 0,
      nightMinutes: currentShiftType === 'NIGHT' ? totalMinutes : 0,
      billableDayMinutes: 0,
      billableNightMinutes: 0,
      dayHourlyRate: tariff.dayHourlyRate,
      nightHourlyRate: tariff.nightHourlyRate,
      dayAmount: 0,
      nightAmount: 0,
      nightCapApplied: false,
      graceApplied: true,
      totalAmount: 0,
      currencyCode: tariff.currencyCode,
      calculatedAt: exitDate.toISOString(),
      currentShiftType,
    };
  }

  let dayMinutes = 0;
  let nightMinutes = 0;

  // Efficient decomposition: full 24h days contribute exact day/night minutes,
  // remainder (< 1440 mins) is scanned minute-by-minute preserving local shift boundaries.
  const dayWindowHours =
    tariff.dayStartHour < tariff.nightStartHour
      ? tariff.nightStartHour - tariff.dayStartHour
      : 24 - tariff.dayStartHour + tariff.nightStartHour;
  const dayMinutesPerFullDay = dayWindowHours * 60;
  const nightMinutesPerFullDay = 1440 - dayMinutesPerFullDay;

  const fullDays = Math.floor(totalMinutes / 1440);
  dayMinutes += fullDays * dayMinutesPerFullDay;
  nightMinutes += fullDays * nightMinutesPerFullDay;

  const remainderMinutes = totalMinutes - fullDays * 1440;
  const cursorBaseMs = startMs + fullDays * 1440 * 60_000;

  for (let i = 0; i < remainderMinutes; i++) {
    const sampleDate = new Date(cursorBaseMs + i * 60_000);
    const shift = getShiftTypeForDate(
      sampleDate,
      tariff.dayStartHour,
      tariff.nightStartHour
    );
    if (shift === 'DAY') {
      dayMinutes += 1;
    } else {
      nightMinutes += 1;
    }
  }

  const billableDayMinutes = roundUpToIncrement(
    dayMinutes,
    tariff.billingIncrementMinutes
  );
  const billableNightMinutes = roundUpToIncrement(
    nightMinutes,
    tariff.billingIncrementMinutes
  );

  const dayAmount = roundMoney((billableDayMinutes / 60) * tariff.dayHourlyRate);
  let nightAmount = roundMoney((billableNightMinutes / 60) * tariff.nightHourlyRate);
  let nightCapApplied = false;

  if (tariff.nightFlatCap !== null && nightMinutes > 0) {
    const nightCycles = Math.max(1, Math.ceil(nightMinutes / Math.max(60, nightMinutesPerFullDay)));
    const maxNightAmount = roundMoney(tariff.nightFlatCap * nightCycles);
    if (nightAmount > maxNightAmount) {
      nightAmount = maxNightAmount;
      nightCapApplied = true;
    }
  }

  const totalAmount = roundMoney(dayAmount + nightAmount);

  return {
    totalMinutes,
    dayMinutes,
    nightMinutes,
    billableDayMinutes,
    billableNightMinutes,
    dayHourlyRate: tariff.dayHourlyRate,
    nightHourlyRate: tariff.nightHourlyRate,
    dayAmount,
    nightAmount,
    nightCapApplied,
    graceApplied: false,
    totalAmount,
    currencyCode: tariff.currencyCode,
    calculatedAt: exitDate.toISOString(),
    currentShiftType,
  };
}
