'use client';

import React, { useState } from 'react';
import {
  CarFront,
  Clock,
  Globe,
  KeyRound,
  MapPin,
  Moon,
  Search,
  ShieldCheck,
  Sun,
  UserCheck,
  UserCircle2,
} from 'lucide-react';
import type { FeeQuote, Locale, PublicUser, ShiftType, SpotType, VehicleType } from '@/domain/types';
import { DICTIONARY, formatDateTime, formatDuration, formatMoney } from '@/i18n/dictionary';
import { LicensePlateBadge, ShiftBadge } from '@/components/LicensePlateBadge';

interface PublicLookupSession {
  ticketCode: string;
  status: string;
  entryTime: string;
  entryShiftType: ShiftType;
  entryPhotoUrl: string;
  spot: {
    code: string;
    zoneLabelEs: string;
    zoneLabelEn: string;
    floorLevel: number;
    spotType: SpotType;
  };
  vehicle: {
    plate: string;
    brand: string;
    model: string;
    color: string;
    vehicleType: VehicleType;
  };
  ownerLabel: string;
  liveQuote: FeeQuote;
  payment: {
    receiptNumber: string;
    amount: number;
    method: string;
    paidAt: string;
  } | null;
}

const DEMO_ACCOUNTS = [
  {
    email: 'admin@parkflow.app',
    pass: 'Admin123!',
    role: 'ADMIN' as const,
    name: 'Carlos Mendoza',
    tagEs: 'Acceso Total',
    tagEn: 'Full Control',
    icon: ShieldCheck,
    accent: 'border-blue-200 bg-blue-50/70 hover:bg-blue-50 dark:border-blue-500/30 dark:bg-blue-500/10',
  },
  {
    email: 'operador@parkflow.app',
    pass: 'Operador123!',
    role: 'OPERATOR' as const,
    name: 'Laura Gómez',
    tagEs: 'Turno Diurno',
    tagEn: 'Day Shift',
    icon: Sun,
    accent: 'border-amber-200 bg-amber-50/70 hover:bg-amber-50 dark:border-amber-500/30 dark:bg-amber-500/10',
  },
  {
    email: 'noche@parkflow.app',
    pass: 'Noche123!',
    role: 'OPERATOR' as const,
    name: 'Andrés Vargas',
    tagEs: 'Turno Nocturno',
    tagEn: 'Night Shift',
    icon: Moon,
    accent: 'border-indigo-200 bg-indigo-50/70 hover:bg-indigo-50 dark:border-indigo-500/30 dark:bg-indigo-500/10',
  },
  {
    email: 'cliente@parkflow.app',
    pass: 'Cliente123!',
    role: 'CUSTOMER' as const,
    name: 'Sofía Ramírez',
    tagEs: 'Placa KLM-482',
    tagEn: 'Plate KLM-482',
    icon: UserCircle2,
    accent: 'border-emerald-200 bg-emerald-50/70 hover:bg-emerald-50 dark:border-emerald-500/30 dark:bg-emerald-500/10',
  },
];

export function LoginPortal({
  locale,
  onToggleLocale,
  darkMode,
  onToggleDarkMode,
  onLoggedIn,
}: {
  locale: Locale;
  onToggleLocale: () => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onLoggedIn: (user: PublicUser) => void;
}) {
  const t = DICTIONARY[locale];
  const [authTab, setAuthTab] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('admin@parkflow.app');
  const [password, setPassword] = useState('Admin123!');
  const [regName, setRegName] = useState('');
  const [regDoc, setRegDoc] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [lookupPlate, setLookupPlate] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupResult, setLookupResult] = useState<PublicLookupSession | null>(null);
  const [lookupNotFound, setLookupNotFound] = useState(false);

  async function doLogin(targetEmail: string, targetPassword: string) {
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: targetEmail, password: targetPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(res.status === 429 ? t.tooManyRequests : t.invalidCredentials);
        return;
      }
      onLoggedIn(data.user);
    } catch {
      setError(t.errors.SERVER_ERROR);
    } finally {
      setLoading(false);
    }
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: regName,
          documentId: regDoc,
          phone: regPhone,
          email: regEmail,
          password: regPassword,
          preferredLocale: locale,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 429) setError(t.tooManyRequests);
        else if (data.error === 'ACCOUNT_ALREADY_EXISTS') setError(t.accountExists);
        else setError(t.errors.SERVER_ERROR);
        return;
      }
      onLoggedIn(data.user);
    } catch {
      setError(t.errors.SERVER_ERROR);
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    await doLogin(email, password);
  }

  async function handlePlateLookup(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = lookupPlate.trim();
    if (cleaned.length < 3) return;
    setLookupLoading(true);
    setLookupNotFound(false);
    setLookupResult(null);
    try {
      const res = await fetch(`/api/public/lookup?plate=${encodeURIComponent(cleaned)}`);
      const data = await res.json();
      if (data.found && data.session) {
        setLookupResult(data.session);
      } else {
        setLookupNotFound(true);
      }
    } catch {
      setLookupNotFound(true);
    } finally {
      setLookupLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-100 via-white to-blue-50/60 dark:from-slate-950 dark:via-slate-950 dark:to-slate-900">
      {/* Top Controls Bar */}
      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm shadow-blue-600/30">
            <CarFront className="h-5 w-5" />
          </div>
          <div>
            <p className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white">
              {t.brandName}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">{t.brandTagline}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleLocale}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 shadow-2xs transition hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Globe className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
            <span>{locale === 'es' ? 'ES → EN' : 'EN → ES'}</span>
          </button>
          <button
            type="button"
            onClick={onToggleDarkMode}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 shadow-2xs transition hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {darkMode ? (
              <>
                <Sun className="h-3.5 w-3.5 text-amber-400" />
                <span className="hidden sm:inline">{t.dayMode}</span>
              </>
            ) : (
              <>
                <Moon className="h-3.5 w-3.5 text-indigo-600" />
                <span className="hidden sm:inline">{t.nightMode}</span>
              </>
            )}
          </button>
        </div>
      </header>

      {/* Main Responsive Split Grid */}
      <main className="mx-auto grid max-w-6xl gap-6 px-4 pb-12 pt-2 sm:px-6 lg:grid-cols-12 lg:items-start">
        {/* Left Column: Hero + Quick Public Plate Lookup */}
        <section className="space-y-6 lg:col-span-6">
          <div className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900/90 sm:p-8">
            <div className="inline-flex items-center gap-2 rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              <span>
                {locale === 'es'
                  ? '24/7 · Turno Diurno y Nocturno · Web Responsive'
                  : '24/7 · Day & Night Shifts · Responsive Web App'}
              </span>
            </div>

            <h1 className="mt-4 text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
              {locale === 'es'
                ? 'Control total de llegadas, fotos, placas y pagos en tiempo real.'
                : 'Real-time car arrivals, vehicle photos, license plates & shift billing.'}
            </h1>
            <p className="mt-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              {locale === 'es'
                ? 'Diseñado para operar sin fricción desde celular, tablet o computadora. Liquida automáticamente tarifas mixtas entre turno diurno y nocturno.'
                : 'Built to run seamlessly across phone, tablet, and desktop. Automatically calculates mixed Day & Night shift parking fees.'}
            </p>

            {/* Quick Plate Lookup Card */}
            <div className="mt-6 rounded-2xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-950/70">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                <Search className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                <h2>{t.quickLookupTitle}</h2>
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {t.quickLookupSubtitle}
              </p>

              <form onSubmit={handlePlateLookup} className="mt-3 flex gap-2">
                <input
                  type="text"
                  value={lookupPlate}
                  onChange={(e) => setLookupPlate(e.target.value.toUpperCase())}
                  placeholder={t.platePlaceholder}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-sm font-bold uppercase tracking-wider text-slate-900 placeholder:font-sans placeholder:font-normal placeholder:normal-case placeholder:tracking-normal placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
                <button
                  type="submit"
                  disabled={lookupLoading}
                  className="shrink-0 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-slate-800 disabled:opacity-50 dark:bg-blue-600 dark:hover:bg-blue-500"
                >
                  {t.searchPlate}
                </button>
              </form>

              <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <span>{locale === 'es' ? 'Placas activas demo:' : 'Try active plates:'}</span>
                {['KLM-482', 'RDM-905', 'EVX-710', 'GLF-624'].map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => setLookupPlate(sample)}
                    className="rounded-md bg-white px-2 py-0.5 font-mono font-bold text-slate-700 ring-1 ring-slate-200 hover:bg-blue-50 hover:text-blue-700 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700"
                  >
                    {sample}
                  </button>
                ))}
              </div>

              {lookupNotFound ? (
                <p className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">
                  {t.plateNotFound}
                </p>
              ) : null}

              {lookupResult ? (
                <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
                  <div className="grid sm:grid-cols-5">
                    <div className="relative h-36 sm:col-span-2 sm:h-full">
                      <img
                        src={lookupResult.entryPhotoUrl}
                        alt={lookupResult.vehicle.plate}
                        className="h-full w-full object-cover"
                      />
                      <span className="absolute left-2 top-2 rounded-md bg-slate-950/80 px-2 py-0.5 font-mono text-xs font-bold text-white">
                        {lookupResult.spot.code}
                      </span>
                    </div>
                    <div className="space-y-2 p-3.5 sm:col-span-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <LicensePlateBadge plate={lookupResult.vehicle.plate} size="sm" />
                        <ShiftBadge shiftType={lookupResult.entryShiftType} locale={locale} compact />
                      </div>
                      <p className="text-sm font-bold text-slate-900 dark:text-white">
                        {lookupResult.vehicle.brand} {lookupResult.vehicle.model} · {lookupResult.vehicle.color}
                      </p>
                      <div className="grid grid-cols-2 gap-1.5 text-xs text-slate-600 dark:text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5 text-blue-500" />
                          {locale === 'es' ? lookupResult.spot.zoneLabelEs : lookupResult.spot.zoneLabelEn}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5 text-amber-500" />
                          {formatDuration(lookupResult.liveQuote.totalMinutes, locale)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between border-t border-slate-100 pt-2 dark:border-slate-800">
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                          {formatDateTime(lookupResult.entryTime, locale)}
                        </span>
                        <span className="font-mono text-base font-extrabold text-emerald-600 dark:text-emerald-400">
                          {formatMoney(
                            lookupResult.payment
                              ? lookupResult.payment.amount
                              : lookupResult.liveQuote.totalAmount
                          )}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </section>

        {/* Right Column: Login Card + 1-Click Role Accounts */}
        <section className="lg:col-span-6">
          <div className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900/90 sm:p-8">
            <div className="mb-5 grid grid-cols-2 rounded-2xl bg-slate-100 p-1 dark:bg-slate-950">
              <button
                type="button"
                onClick={() => {
                  setAuthTab('login');
                  setError(null);
                }}
                className={`rounded-xl py-2 text-xs font-extrabold transition ${
                  authTab === 'login'
                    ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                }`}
              >
                {t.loginTitle}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthTab('register');
                  setError(null);
                }}
                className={`rounded-xl py-2 text-xs font-extrabold transition ${
                  authTab === 'register'
                    ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                }`}
              >
                {t.registerTab}
              </button>
            </div>

            {authTab === 'login' ? (
              <>
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                    <KeyRound className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                      {t.loginTitle}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{t.loginSubtitle}</p>
                  </div>
                </div>

                <form onSubmit={handleSubmit} className="mt-5 space-y-4">
                  <div>
                    <label className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-300">
                      {t.email}
                    </label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-300">
                      {t.password}
                    </label>
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                  </div>

                  {error ? (
                    <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
                      {error}
                    </div>
                  ) : null}

                  <button
                    type="submit"
                    disabled={loading}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-sm font-bold text-white shadow-sm shadow-blue-600/25 transition hover:bg-blue-700 disabled:opacity-60"
                  >
                    <UserCheck className="h-4 w-4" />
                    <span>{loading ? t.signingIn : t.signIn}</span>
                  </button>
                </form>
              </>
            ) : (
              <>
                <div>
                  <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                    {t.registerTitle}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {t.registerSubtitle}
                  </p>
                </div>

                <form onSubmit={handleRegister} className="mt-4 space-y-3">
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                      {t.ownerName} *
                    </label>
                    <input
                      type="text"
                      required
                      minLength={3}
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      placeholder="Ej: Laura Martínez"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                        {t.ownerDocument} *
                      </label>
                      <input
                        type="text"
                        required
                        minLength={4}
                        value={regDoc}
                        onChange={(e) => setRegDoc(e.target.value.toUpperCase())}
                        placeholder="CC-10203040"
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                        {t.ownerPhone} *
                      </label>
                      <input
                        type="tel"
                        required
                        minLength={6}
                        value={regPhone}
                        onChange={(e) => setRegPhone(e.target.value)}
                        placeholder="+57 310 555 0000"
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                      {t.email} *
                    </label>
                    <input
                      type="email"
                      required
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                      {t.password} *
                    </label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                  </div>

                  {error ? (
                    <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
                      {error}
                    </div>
                  ) : null}

                  <button
                    type="submit"
                    disabled={loading}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-60"
                  >
                    <UserCheck className="h-4 w-4" />
                    <span>{loading ? t.saving : t.createMyAccount}</span>
                  </button>
                </form>
              </>
            )}

            {/* Quick Role Switcher Demo Cards */}
            <div className="mt-6 border-t border-slate-200 pt-5 dark:border-slate-800">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {t.quickAccessTitle}
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {t.quickAccessHint}
              </p>

              <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                {DEMO_ACCOUNTS.map((acc) => {
                  const Icon = acc.icon;
                  return (
                    <button
                      key={acc.email}
                      type="button"
                      disabled={loading}
                      onClick={() => {
                        setEmail(acc.email);
                        setPassword(acc.pass);
                        void doLogin(acc.email, acc.pass);
                      }}
                      className={`group flex flex-col items-start rounded-xl border p-3 text-left transition ${acc.accent}`}
                    >
                      <div className="flex w-full items-center justify-between">
                        <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-900 dark:text-white">
                          <Icon className="h-4 w-4" />
                          {t.roles[acc.role]}
                        </span>
                        <span className="rounded-md bg-white/80 px-1.5 py-0.5 text-[10px] font-bold text-slate-700 dark:bg-slate-900/80 dark:text-slate-300">
                          {locale === 'es' ? acc.tagEs : acc.tagEn}
                        </span>
                      </div>
                      <span className="mt-1 text-xs font-semibold text-slate-700 dark:text-slate-300">
                        {acc.name}
                      </span>
                      <span className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {acc.email}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
