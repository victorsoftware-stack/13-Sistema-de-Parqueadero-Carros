'use client';

import React, { useState } from 'react';
import {
  Banknote,
  CheckCircle2,
  Clock,
  CreditCard,
  DoorOpen,
  IdCard,
  Landmark,
  Mail,
  MapPin,
  MessageCircle,
  Moon,
  Phone,
  Printer,
  QrCode,
  Receipt,
  Sun,
  User,
  X,
} from 'lucide-react';
import type { Locale, ParkingSessionDetail, PaymentMethod, Role } from '@/domain/types';
import { DICTIONARY, formatDateTime, formatDuration, formatMoney } from '@/i18n/dictionary';
import { LicensePlateBadge, ShiftBadge } from '@/components/LicensePlateBadge';
import { TicketQrSvg } from '@/components/TicketQrSvg';

export function VehicleDetailModal({
  session,
  locale,
  userRole,
  onClose,
  onUpdated,
}: {
  session: ParkingSessionDetail;
  locale: Locale;
  userRole: Role;
  onClose: () => void;
  onUpdated: (updated: ParkingSessionDetail) => void;
}) {
  const t = DICTIONARY[locale];
  const isStaff = userRole === 'ADMIN' || userRole === 'OPERATOR';

  const [current, setCurrent] = useState<ParkingSessionDetail>(session);
  const [method, setMethod] = useState<PaymentMethod>(isStaff ? 'CASH' : 'QR_DIGITAL');
  const [referenceCode, setReferenceCode] = useState('');
  const [checkoutNow, setCheckoutNow] = useState(isStaff);
  const [posThermalMode, setPosThermalMode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function buildWhatsAppUrl(): string {
    const digits = current.owner.phone.replace(/[^\d]/g, '');
    const amountText = formatMoney(displayTotal);
    const lines =
      locale === 'es'
        ? [
            `🚗 *ParkFlow Pro · ${current.payment ? 'Comprobante de Pago' : 'Ticket de Ingreso'}*`,
            `• Ticket: ${current.ticketCode}`,
            ...(current.payment ? [`• Recibo: ${current.payment.receiptNumber}`] : []),
            `• Placa: *${current.vehicle.plate}* (${current.vehicle.brand} ${current.vehicle.model})`,
            `• Celda: *${current.spot.code}* (${current.spot.zoneLabelEs})`,
            `• Turno: ${t.shifts[current.entryShiftType]}`,
            `• Ingreso: ${formatDateTime(current.entryTime, locale)}`,
            `• ${current.payment ? 'Total Pagado' : 'Tarifa Actual'}: *${amountText}*`,
          ]
        : [
            `🚗 *ParkFlow Pro · ${current.payment ? 'Payment Receipt' : 'Parking Ticket'}*`,
            `• Ticket: ${current.ticketCode}`,
            ...(current.payment ? [`• Receipt: ${current.payment.receiptNumber}`] : []),
            `• Plate: *${current.vehicle.plate}* (${current.vehicle.brand} ${current.vehicle.model})`,
            `• Bay: *${current.spot.code}* (${current.spot.zoneLabelEn})`,
            `• Shift: ${t.shifts[current.entryShiftType]}`,
            `• Arrival: ${formatDateTime(current.entryTime, locale)}`,
            `• ${current.payment ? 'Total Paid' : 'Current Fee'}: *${amountText}*`,
          ];
    const encoded = encodeURIComponent(lines.join('\n'));
    return digits ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
  }

  const availableMethods: Array<{ id: PaymentMethod; icon: React.ComponentType<{ className?: string }> }> = isStaff
    ? [
        { id: 'CASH', icon: Banknote },
        { id: 'CARD', icon: CreditCard },
        { id: 'TRANSFER', icon: Landmark },
        { id: 'QR_DIGITAL', icon: QrCode },
      ]
    : [
        { id: 'QR_DIGITAL', icon: QrCode },
        { id: 'CARD', icon: CreditCard },
        { id: 'TRANSFER', icon: Landmark },
      ];

  const isParked = current.status === 'PARKED';
  const isPaid = current.status === 'PAID';
  const isCompleted = current.status === 'COMPLETED';

  const displayDayMinutes = isParked ? current.liveQuote.dayMinutes : current.dayMinutes;
  const displayNightMinutes = isParked ? current.liveQuote.nightMinutes : current.nightMinutes;
  const displayDayAmount = isParked ? current.liveQuote.dayAmount : current.dayAmount;
  const displayNightAmount = isParked ? current.liveQuote.nightAmount : current.nightAmount;
  const displayTotal = isParked ? current.liveQuote.totalAmount : current.totalAmount;

  async function handlePayment(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/sessions/${current.id}/pay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          method,
          referenceCode: referenceCode || undefined,
          checkoutNow: isStaff ? checkoutNow : false,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(t.errors[data.error] ?? t.errors.SERVER_ERROR);
        return;
      }
      setCurrent(data.session);
      onUpdated(data.session);
    } catch {
      setError(t.errors.SERVER_ERROR);
    } finally {
      setBusy(false);
    }
  }

  async function handleGateExit() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/sessions/${current.id}/checkout`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) {
        setError(t.errors[data.error] ?? t.errors.SERVER_ERROR);
        return;
      }
      setCurrent(data.session);
      onUpdated(data.session);
    } catch {
      setError(t.errors.SERVER_ERROR);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/65 p-0 backdrop-blur-xs sm:items-center sm:p-4">
      <div className="flex max-h-[94vh] w-full max-w-4xl flex-col overflow-hidden rounded-t-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 sm:rounded-3xl">
        {/* Top Modal Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2.5">
            <LicensePlateBadge plate={current.vehicle.plate} size="md" />
            <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-mono text-xs font-extrabold text-slate-800 dark:bg-slate-800 dark:text-slate-200">
              {current.spot.code}
            </span>
            <ShiftBadge shiftType={current.entryShiftType} locale={locale} compact />
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                isCompleted
                  ? 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  : isPaid
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                  : 'bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-300'
              }`}
            >
              {t.sessionStatuses[current.status]}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Content */}
        <div className="grid flex-1 gap-6 overflow-y-auto p-5 lg:grid-cols-12">
          {/* Left Side: Car Photo + Vehicle & Owner Info */}
          <div className="space-y-4 lg:col-span-6">
            <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-slate-900 dark:border-slate-800">
              <img
                src={current.entryPhotoUrl}
                alt={current.vehicle.plate}
                className="h-56 w-full object-cover sm:h-64"
              />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/90 via-slate-950/40 to-transparent p-4 text-white">
                <p className="text-base font-extrabold">
                  {current.vehicle.brand} {current.vehicle.model}
                </p>
                <p className="text-xs text-slate-200">
                  {t.vehicleTypes[current.vehicle.vehicleType]} · {current.vehicle.color} ·{' '}
                  {current.ticketCode}
                </p>
              </div>
            </div>

            {/* Stay Metadata */}
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
                  <Clock className="h-3.5 w-3.5 text-blue-500" />
                  {t.arrivalTime}
                </span>
                <p className="mt-1 font-bold text-slate-900 dark:text-white">
                  {formatDateTime(current.entryTime, locale)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
                  <MapPin className="h-3.5 w-3.5 text-amber-500" />
                  {t.assignedSpot}
                </span>
                <p className="mt-1 font-bold text-slate-900 dark:text-white">
                  {current.spot.code} ·{' '}
                  {locale === 'es' ? current.spot.zoneLabelEs : current.spot.zoneLabelEn}
                </p>
              </div>
            </div>

            {/* Owner Details Card */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-950/60">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {t.ownerDetails}
              </h3>
              <div className="mt-3 space-y-2 text-sm">
                <div className="flex items-center gap-2.5 font-bold text-slate-900 dark:text-white">
                  <User className="h-4 w-4 text-blue-600" />
                  <span>{current.owner.fullName}</span>
                </div>
                <div className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300">
                  <IdCard className="h-4 w-4 text-slate-400" />
                  <span className="font-mono">{current.owner.documentId}</span>
                </div>
                <a
                  href={`tel:${current.owner.phone}`}
                  className="flex items-center gap-2.5 text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
                >
                  <Phone className="h-4 w-4" />
                  <span>{current.owner.phone}</span>
                </a>
                {current.owner.email ? (
                  <div className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300">
                    <Mail className="h-4 w-4 text-slate-400" />
                    <span>{current.owner.email}</span>
                  </div>
                ) : null}
              </div>
              {current.inspectionChecklist && current.inspectionChecklist.length > 0 ? (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {current.inspectionChecklist.map((code) => (
                    <span
                      key={code}
                      className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300"
                    >
                      ✓ {t.inspectionItems[code] ?? code}
                    </span>
                  ))}
                </div>
              ) : null}
              {current.notes ? (
                <p className="mt-3 rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-600 dark:bg-slate-900 dark:text-slate-400">
                  {current.notes}
                </p>
              ) : null}
              <a
                href={buildWhatsAppUrl()}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-extrabold text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300"
              >
                <MessageCircle className="h-4 w-4" />
                <span>{t.sendWhatsApp}</span>
              </a>
            </div>
          </div>

          {/* Right Side: Split Shift Billing + Payment OR Digital Receipt */}
          <div className="space-y-4 lg:col-span-6">
            {/* Day / Night Shift Fee Breakdown */}
            <div className="rounded-2xl border border-slate-200 bg-slate-50/90 p-4 dark:border-slate-800 dark:bg-slate-950/70">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  {t.billingBreakdown}
                </h3>
                <span className="font-mono text-xs font-bold text-slate-500">
                  {formatDuration(displayDayMinutes + displayNightMinutes, locale)}
                </span>
              </div>

              <div className="mt-3 space-y-2.5 text-sm">
                <div className="flex items-center justify-between rounded-xl bg-white px-3 py-2.5 dark:bg-slate-900">
                  <div className="flex items-center gap-2">
                    <Sun className="h-4 w-4 text-amber-500" />
                    <div>
                      <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                        {t.dayMinutesLabel}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {formatDuration(displayDayMinutes, locale)} ·{' '}
                        {formatMoney(current.liveQuote.dayHourlyRate)}/h
                      </p>
                    </div>
                  </div>
                  <span className="font-mono font-bold text-slate-900 dark:text-white">
                    {formatMoney(displayDayAmount)}
                  </span>
                </div>

                <div className="flex items-center justify-between rounded-xl bg-white px-3 py-2.5 dark:bg-slate-900">
                  <div className="flex items-center gap-2">
                    <Moon className="h-4 w-4 text-indigo-500" />
                    <div>
                      <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                        {t.nightMinutesLabel}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {formatDuration(displayNightMinutes, locale)} ·{' '}
                        {formatMoney(current.liveQuote.nightHourlyRate)}/h
                      </p>
                    </div>
                  </div>
                  <span className="font-mono font-bold text-slate-900 dark:text-white">
                    {formatMoney(displayNightAmount)}
                  </span>
                </div>

                {current.liveQuote.graceApplied && isParked ? (
                  <p className="rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                    {t.graceApplied}
                  </p>
                ) : null}

                {current.liveQuote.nightCapApplied && isParked ? (
                  <p className="rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                    {t.nightCapApplied}
                  </p>
                ) : null}

                <div className="flex items-center justify-between border-t border-slate-200 pt-3 dark:border-slate-800">
                  <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                    {isParked ? t.totalDue : t.totalPaid}
                  </span>
                  <span className="font-mono text-2xl font-black text-emerald-600 dark:text-emerald-400">
                    {formatMoney(displayTotal)}
                  </span>
                </div>
              </div>
            </div>

            {error ? (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
                {error}
              </div>
            ) : null}

            {/* Payment Form (if still PARKED) */}
            {isParked ? (
              <form
                onSubmit={handlePayment}
                className="space-y-4 rounded-2xl border border-blue-200/80 bg-blue-50/40 p-4 dark:border-blue-500/20 dark:bg-blue-500/5"
              >
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-blue-900 dark:text-blue-300">
                  {t.paymentSection}
                </h3>

                <div className="grid grid-cols-2 gap-2">
                  {availableMethods.map((m) => {
                    const Icon = m.icon;
                    const active = method === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setMethod(m.id)}
                        className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left text-xs font-bold transition ${
                          active
                            ? 'border-blue-600 bg-blue-600 text-white shadow-xs'
                            : 'border-slate-200 bg-white text-slate-700 hover:border-blue-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                        }`}
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        <span className="truncate">{t.paymentMethods[m.id]}</span>
                      </button>
                    );
                  })}
                </div>

                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                    {t.paymentRef}
                  </label>
                  <input
                    type="text"
                    value={referenceCode}
                    onChange={(e) => setReferenceCode(e.target.value)}
                    placeholder="POS-99412 / TXN-2026"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>

                {isStaff ? (
                  <label className="flex cursor-pointer items-center gap-2.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={checkoutNow}
                      onChange={(e) => setCheckoutNow(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    <span>{t.checkoutImmediately}</span>
                  </label>
                ) : null}

                <button
                  type="submit"
                  disabled={busy}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-extrabold text-white shadow-sm shadow-emerald-600/25 transition hover:bg-emerald-700 disabled:opacity-60"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>
                    {busy
                      ? t.saving
                      : !isStaff
                      ? `${t.payNowOnline} · ${formatMoney(displayTotal)}`
                      : checkoutNow
                      ? `${t.payAndCheckout} · ${formatMoney(displayTotal)}`
                      : `${t.payOnly} · ${formatMoney(displayTotal)}`}
                  </span>
                </button>
              </form>
            ) : null}

            {/* Printable Receipt & Exit Gate Action (when PAID or COMPLETED) */}
            {(isPaid || isCompleted) && current.payment ? (
              <div className="space-y-3">
                <div
                  id="printable-receipt"
                  data-pos-thermal={posThermalMode ? 'true' : 'false'}
                  className={`rounded-2xl border-2 border-dashed border-emerald-300 bg-white p-4 shadow-xs dark:border-emerald-500/40 dark:bg-slate-950 ${
                    posThermalMode ? 'mx-auto max-w-[300px] font-mono text-[11px]' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                        <Receipt className="h-4 w-4" />
                        <span>{t.receiptTitle}</span>
                      </div>
                      <p className="mt-1 font-mono text-sm font-black text-slate-900 dark:text-white">
                        {current.payment.receiptNumber}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {t.ticketNumber}: {current.ticketCode}
                      </p>
                      <div className="mt-2 space-y-1 text-xs text-slate-700 dark:text-slate-300">
                        <p>
                          <strong>{t.plate}:</strong>{' '}
                          <span className="font-mono font-bold">{current.vehicle.plate}</span> ·{' '}
                          {current.spot.code}
                        </p>
                        <p>
                          <strong>{t.ownerName}:</strong> {current.owner.fullName}
                        </p>
                        <p>
                          <strong>{t.paymentMethod}:</strong>{' '}
                          {t.paymentMethods[current.payment.method]}
                          {current.payment.referenceCode ? ` (${current.payment.referenceCode})` : ''}
                        </p>
                        <p>
                          <strong>{t.totalPaid}:</strong>{' '}
                          <span className="font-mono font-extrabold text-emerald-600 dark:text-emerald-400">
                            {formatMoney(current.payment.amount)}
                          </span>
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-col items-center">
                      <TicketQrSvg
                        code={`${current.payment.receiptNumber}|${current.vehicle.plate}|${current.payment.amount}`}
                        size={96}
                      />
                      <span className="mt-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-black text-emerald-800">
                        {t.paidBadge}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPosThermalMode(false);
                      setTimeout(() => window.print(), 60);
                    }}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-bold text-slate-800 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  >
                    <Printer className="h-4 w-4" />
                    <span>{t.printReceipt}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setPosThermalMode(true);
                      setTimeout(() => window.print(), 60);
                    }}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-bold text-slate-800 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  >
                    <Receipt className="h-4 w-4 text-blue-600" />
                    <span>{t.printPosThermal}</span>
                  </button>

                  {isPaid && isStaff ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleGateExit}
                      className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-extrabold text-white shadow-xs transition hover:bg-blue-700 disabled:opacity-60"
                    >
                      <DoorOpen className="h-4 w-4" />
                      <span>{busy ? t.saving : t.confirmExitGate}</span>
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
