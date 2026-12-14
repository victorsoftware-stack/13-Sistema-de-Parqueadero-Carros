'use client';

import React, { useState } from 'react';
import {
  ArrowRightLeft,
  Banknote,
  CheckCircle2,
  Clock,
  CreditCard,
  Moon,
  Sun,
  UserCheck,
  Wallet,
} from 'lucide-react';
import type { Locale, ShiftRecord, ShiftType } from '@/domain/types';
import { DICTIONARY, formatDateTime, formatMoney } from '@/i18n/dictionary';
import { ShiftBadge } from '@/components/LicensePlateBadge';

export function ShiftConsole({
  locale,
  activeShift,
  shifts,
  onShiftChanged,
}: {
  locale: Locale;
  activeShift: ShiftRecord | null;
  shifts: ShiftRecord[];
  onShiftChanged: () => void;
}) {
  const t = DICTIONARY[locale];
  const recommendedNext: ShiftType = activeShift?.shiftType === 'DAY' ? 'NIGHT' : 'DAY';

  const [nextShiftType, setNextShiftType] = useState<ShiftType>(recommendedNext);
  const [closingCash, setClosingCash] = useState<string>(
    activeShift ? String(activeShift.expectedCash.toFixed(2)) : '100.00'
  );
  const [openingCash, setOpeningCash] = useState<string>('100.00');
  const [handoverNotes, setHandoverNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const parsedClosing = Number(closingCash) || 0;
  const diff = activeShift ? Math.round((parsedClosing - activeShift.expectedCash) * 100) / 100 : 0;

  async function handleSwitchShift(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/shifts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nextShiftType,
          closingCash: parsedClosing,
          openingCash: Number(openingCash) || 0,
          handoverNotes,
        }),
      });
      if (res.ok) {
        setHandoverNotes('');
        setFeedback(
          locale === 'es'
            ? `Turno cambiado exitosamente a ${t.shifts[nextShiftType]}.`
            : `Shift successfully switched to ${t.shifts[nextShiftType]}.`
        );
        onShiftChanged();
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">
          {t.shiftConsoleTitle}
        </h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          {t.shiftConsoleSubtitle}
        </p>
      </div>

      {/* Active Shift Hero + Handover Form */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Current Active Shift */}
        <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900 lg:col-span-7">
          {activeShift ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    className={`flex h-12 w-12 items-center justify-center rounded-2xl ${
                      activeShift.shiftType === 'DAY'
                        ? 'bg-amber-100 text-amber-600 dark:bg-amber-500/20 dark:text-amber-300'
                        : 'bg-indigo-100 text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-300'
                    }`}
                  >
                    {activeShift.shiftType === 'DAY' ? (
                      <Sun className="h-6 w-6" />
                    ) : (
                      <Moon className="h-6 w-6" />
                    )}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-base font-extrabold text-slate-900 dark:text-white">
                        {t.shifts[activeShift.shiftType]}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                        {t.activeShift}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {t.shiftHours[activeShift.shiftType]} · {t.openedAt}:{' '}
                      {formatDateTime(activeShift.openedAt, locale)}
                    </p>
                  </div>
                </div>
                <div className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  <UserCheck className="h-4 w-4 text-blue-600" />
                  <span>{activeShift.operatorName}</span>
                </div>
              </div>

              <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                    <Wallet className="h-3.5 w-3.5" />
                    {t.openingCash}
                  </span>
                  <p className="mt-1 font-mono text-lg font-extrabold text-slate-900 dark:text-white">
                    {formatMoney(activeShift.openingCash)}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                    <Banknote className="h-3.5 w-3.5 text-emerald-500" />
                    {t.cashCollected}
                  </span>
                  <p className="mt-1 font-mono text-lg font-extrabold text-emerald-600 dark:text-emerald-400">
                    {formatMoney(activeShift.cashPaymentsTotal)}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                    <CreditCard className="h-3.5 w-3.5 text-blue-500" />
                    {t.digitalCollected}
                  </span>
                  <p className="mt-1 font-mono text-lg font-extrabold text-blue-600 dark:text-blue-400">
                    {formatMoney(activeShift.digitalPaymentsTotal)}
                  </p>
                </div>
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5 dark:border-emerald-500/30 dark:bg-emerald-500/10">
                  <span className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
                    {t.expectedCash}
                  </span>
                  <p className="mt-1 font-mono text-lg font-black text-emerald-700 dark:text-emerald-300">
                    {formatMoney(activeShift.expectedCash)}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <span className="text-[11px] font-semibold text-slate-500">
                    {t.totalShiftRevenue}
                  </span>
                  <p className="mt-1 font-mono text-lg font-extrabold text-slate-900 dark:text-white">
                    {formatMoney(activeShift.paymentsTotal)}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                    <Clock className="h-3.5 w-3.5" />
                    {t.vehiclesInOut}
                  </span>
                  <p className="mt-1 font-mono text-lg font-extrabold text-slate-900 dark:text-white">
                    {activeShift.checkInsCount} / {activeShift.checkOutsCount}
                  </p>
                </div>
              </div>
            </>
          ) : (
            <p className="text-sm text-slate-500">{t.noActiveShift}</p>
          )}
        </div>

        {/* Switch Shift / Reconciliation Form */}
        <form
          onSubmit={handleSwitchShift}
          className="space-y-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900 lg:col-span-5"
        >
          <div className="flex items-center gap-2">
            <ArrowRightLeft className="h-4 w-4 text-blue-600" />
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
              {t.switchShiftTitle}
            </h3>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-300">
              {t.nextShiftType}
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(['DAY', 'NIGHT'] as const).map((st) => {
                const selected = nextShiftType === st;
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setNextShiftType(st)}
                    className={`flex items-center justify-center gap-2 rounded-xl border py-2.5 text-xs font-extrabold transition ${
                      selected
                        ? st === 'DAY'
                          ? 'border-amber-500 bg-amber-500 text-white'
                          : 'border-indigo-600 bg-indigo-600 text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
                    }`}
                  >
                    {st === 'DAY' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                    <span>{t.shifts[st]}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                {t.closingCashDeclared}
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={closingCash}
                onChange={(e) => setClosingCash(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm font-bold text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                {t.nextOpeningCash}
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={openingCash}
                onChange={(e) => setOpeningCash(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm font-bold text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
          </div>

          {activeShift ? (
            <div
              className={`flex items-center justify-between rounded-xl px-3 py-2 text-xs font-bold ${
                diff === 0
                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                  : diff > 0
                  ? 'bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300'
                  : 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
              }`}
            >
              <span>
                {diff === 0 ? t.shiftDiffOk : diff > 0 ? t.shiftDiffOver : t.shiftDiffShort}
              </span>
              <span className="font-mono">
                {diff >= 0 ? `+${formatMoney(diff)}` : formatMoney(diff)}
              </span>
            </div>
          ) : null}

          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
              {t.handoverNotes}
            </label>
            <textarea
              rows={2}
              value={handoverNotes}
              onChange={(e) => setHandoverNotes(e.target.value)}
              placeholder={t.handoverPlaceholder}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          {feedback ? (
            <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{feedback}</span>
            </div>
          ) : null}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-blue-700 disabled:opacity-50"
          >
            {submitting ? t.saving : t.executeShiftSwitch}
          </button>
        </form>
      </div>

      {/* Shift Audit History */}
      <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
          {t.shiftHistory}
        </h3>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <th className="pb-2.5 font-bold">#</th>
                <th className="pb-2.5 font-bold">{t.activeShift}</th>
                <th className="pb-2.5 font-bold">{t.operatorOnDuty}</th>
                <th className="pb-2.5 font-bold">{t.openedAt}</th>
                <th className="pb-2.5 font-bold">{t.cashCollected}</th>
                <th className="pb-2.5 font-bold">{t.digitalCollected}</th>
                <th className="pb-2.5 font-bold">{t.totalShiftRevenue}</th>
                <th className="pb-2.5 font-bold">{t.handoverNotes}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {shifts.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="py-3 font-mono font-bold text-slate-500">#{s.id}</td>
                  <td className="py-3">
                    <ShiftBadge shiftType={s.shiftType} locale={locale} compact />
                  </td>
                  <td className="py-3 font-semibold text-slate-800 dark:text-slate-200">
                    {s.operatorName}
                  </td>
                  <td className="py-3 text-slate-600 dark:text-slate-400">
                    {formatDateTime(s.openedAt, locale)}
                  </td>
                  <td className="py-3 font-mono font-bold text-emerald-600 dark:text-emerald-400">
                    {formatMoney(s.cashPaymentsTotal)}
                  </td>
                  <td className="py-3 font-mono font-bold text-blue-600 dark:text-blue-400">
                    {formatMoney(s.digitalPaymentsTotal)}
                  </td>
                  <td className="py-3 font-mono font-extrabold text-slate-900 dark:text-white">
                    {formatMoney(s.paymentsTotal)}
                  </td>
                  <td className="max-w-xs truncate py-3 text-slate-500 dark:text-slate-400">
                    {s.handoverNotes || '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
