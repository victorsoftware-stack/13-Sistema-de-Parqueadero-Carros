'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CarFront,
  Clock,
  CreditCard,
  Download,
  Globe,
  History,
  LayoutGrid,
  LogOut,
  MapPin,
  Moon,
  Phone,
  Plus,
  QrCode,
  Receipt,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Sun,
  User,
  Zap,
} from 'lucide-react';
import type {
  DashboardSnapshot,
  Locale,
  ParkingSessionDetail,
  ParkingSpot,
  PublicUser,
  ShiftType,
  SpotStatus,
} from '@/domain/types';
import { DICTIONARY, formatDateTime, formatDuration, formatMoney } from '@/i18n/dictionary';
import { LicensePlateBadge, ShiftBadge } from '@/components/LicensePlateBadge';
import { LoginPortal } from '@/components/LoginPortal';
import { CheckInModal } from '@/components/CheckInModal';
import { VehicleDetailModal } from '@/components/VehicleDetailModal';
import { ShiftConsole } from '@/components/ShiftConsole';
import { AdminSettingsView } from '@/components/AdminSettingsView';
import { QrScannerModal } from '@/components/QrScannerModal';

type NavTab = 'overview' | 'vehicles' | 'shifts' | 'history' | 'admin';

export function ParkingAppShell({
  initialSnapshot,
}: {
  initialSnapshot: DashboardSnapshot | null;
}) {
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(initialSnapshot);
  const [locale, setLocale] = useState<Locale>(
    initialSnapshot?.user.preferredLocale ?? 'es'
  );
  const [darkMode, setDarkMode] = useState(false);
  const [activeTab, setActiveTab] = useState<NavTab>(
    initialSnapshot?.user.role === 'CUSTOMER' ? 'vehicles' : 'overview'
  );

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [zoneFilter, setZoneFilter] = useState<'ALL' | 'A' | 'B' | 'C'>('ALL');
  const [spotStatusFilter, setSpotStatusFilter] = useState<'ALL' | SpotStatus>('ALL');
  const [shiftFilter, setShiftFilter] = useState<'ALL' | ShiftType>('ALL');

  // Modals & refresh
  const [checkInOpen, setCheckInOpen] = useState(false);
  const [checkInSpotId, setCheckInSpotId] = useState<number | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [selectedSession, setSelectedSession] = useState<ParkingSessionDetail | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // Sync theme with localStorage + <html>.dark class
  useEffect(() => {
    try {
      const savedTheme = localStorage.getItem('parkflow_theme');
      const savedLocale = localStorage.getItem('parkflow_locale');
      if (savedTheme === 'dark') {
        setDarkMode(true);
        document.documentElement.classList.add('dark');
      } else if (savedTheme === 'light') {
        setDarkMode(false);
        document.documentElement.classList.remove('dark');
      } else if (initialSnapshot?.activeShift?.shiftType === 'NIGHT') {
        setDarkMode(true);
        document.documentElement.classList.add('dark');
      }
      if (!initialSnapshot && (savedLocale === 'es' || savedLocale === 'en')) {
        setLocale(savedLocale);
      }
    } catch {
      // ignore storage errors
    }
  }, [initialSnapshot]);

  const toggleDarkMode = useCallback(() => {
    setDarkMode((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle('dark', next);
      try {
        localStorage.setItem('parkflow_theme', next ? 'dark' : 'light');
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const toggleLocale = useCallback(() => {
    setLocale((prev) => {
      const next: Locale = prev === 'es' ? 'en' : 'es';
      document.documentElement.lang = next;
      try {
        localStorage.setItem('parkflow_locale', next);
      } catch {
        // ignore
      }
      if (snapshot) {
        void fetch('/api/auth/me', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ preferredLocale: next }),
        });
      }
      return next;
    });
  }, [snapshot]);

  const refreshDashboard = useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await fetch('/api/dashboard', { cache: 'no-store' });
      if (res.status === 401) {
        setSnapshot(null);
        return;
      }
      if (res.ok) {
        const data = (await res.json()) as DashboardSnapshot;
        setSnapshot(data);
      }
    } finally {
      setRefreshing(false);
    }
  }, []);

  // Periodic live quote refresh every 60s when logged in
  useEffect(() => {
    if (!snapshot) return;
    const id = window.setInterval(() => {
      void refreshDashboard();
    }, 60_000);
    return () => window.clearInterval(id);
  }, [snapshot, refreshDashboard]);

  async function handleLoggedIn(user: PublicUser) {
    setLocale(user.preferredLocale);
    setActiveTab(user.role === 'CUSTOMER' ? 'vehicles' : 'overview');
    await refreshDashboard();
  }

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    setSnapshot(null);
    setSelectedSession(null);
    setCheckInOpen(false);
  }

  // Filter spots
  const filteredSpots = useMemo(() => {
    if (!snapshot) return [];
    const q = searchQuery.trim().toLowerCase();
    return snapshot.spots.filter((spot) => {
      if (zoneFilter !== 'ALL' && spot.zone !== zoneFilter) return false;
      if (spotStatusFilter !== 'ALL' && spot.status !== spotStatusFilter) return false;
      if (q) {
        const codeMatch = spot.code.toLowerCase().includes(q);
        const plateMatch = spot.activeSession?.plate.toLowerCase().includes(q);
        const ownerMatch = spot.activeSession?.ownerName.toLowerCase().includes(q);
        if (!codeMatch && !plateMatch && !ownerMatch) return false;
      }
      return true;
    });
  }, [snapshot, zoneFilter, spotStatusFilter, searchQuery]);

  // Filter active sessions
  const filteredActiveSessions = useMemo(() => {
    if (!snapshot) return [];
    const q = searchQuery.trim().toLowerCase();
    return snapshot.activeSessions.filter((s) => {
      if (shiftFilter !== 'ALL' && s.entryShiftType !== shiftFilter) return false;
      if (!q) return true;
      return (
        s.vehicle.plate.toLowerCase().includes(q) ||
        s.owner.fullName.toLowerCase().includes(q) ||
        s.owner.documentId.toLowerCase().includes(q) ||
        s.owner.phone.toLowerCase().includes(q) ||
        s.spot.code.toLowerCase().includes(q) ||
        s.ticketCode.toLowerCase().includes(q)
      );
    });
  }, [snapshot, searchQuery, shiftFilter]);

  // Filter history
  const filteredHistory = useMemo(() => {
    if (!snapshot) return [];
    const q = searchQuery.trim().toLowerCase();
    return snapshot.recentHistory.filter((s) => {
      if (shiftFilter !== 'ALL' && s.entryShiftType !== shiftFilter) return false;
      if (!q) return true;
      return (
        s.vehicle.plate.toLowerCase().includes(q) ||
        s.owner.fullName.toLowerCase().includes(q) ||
        s.ticketCode.toLowerCase().includes(q) ||
        (s.payment?.receiptNumber.toLowerCase().includes(q) ?? false)
      );
    });
  }, [snapshot, searchQuery, shiftFilter]);

  function exportHistoryCsv() {
    if (!snapshot) return;
    const rows = [
      ['Ticket', 'Receipt', 'Plate', 'Vehicle', 'Owner', 'Document', 'Spot', 'Shift', 'Entry', 'Exit', 'DayMin', 'NightMin', 'TotalUSD', 'Method'],
      ...snapshot.recentHistory.map((s) => [
        s.ticketCode,
        s.payment?.receiptNumber ?? '',
        s.vehicle.plate,
        `${s.vehicle.brand} ${s.vehicle.model}`,
        s.owner.fullName,
        s.owner.documentId,
        s.spot.code,
        s.entryShiftType,
        s.entryTime,
        s.exitTime ?? '',
        String(s.dayMinutes),
        String(s.nightMinutes),
        s.totalAmount.toFixed(2),
        s.payment?.method ?? '',
      ]),
    ];
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `parkflow-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // Unauthenticated -> Show Responsive Login + Public Plate Lookup Portal
  if (!snapshot) {
    return (
      <LoginPortal
        locale={locale}
        onToggleLocale={toggleLocale}
        darkMode={darkMode}
        onToggleDarkMode={toggleDarkMode}
        onLoggedIn={handleLoggedIn}
      />
    );
  }

  const t = DICTIONARY[locale];
  const { user, metrics, activeShift } = snapshot;
  const isStaff = user.role === 'ADMIN' || user.role === 'OPERATOR';
  const isAdmin = user.role === 'ADMIN';

  const navItems: Array<{
    id: NavTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = isStaff
    ? [
        { id: 'overview', label: t.nav.overview, icon: LayoutGrid },
        {
          id: 'vehicles',
          label: t.nav.vehicles,
          icon: CarFront,
          badge: snapshot.activeSessions.length,
        },
        { id: 'shifts', label: t.nav.shifts, icon: activeShift?.shiftType === 'NIGHT' ? Moon : Sun },
        { id: 'history', label: t.nav.history, icon: History },
        ...(isAdmin ? [{ id: 'admin' as const, label: t.nav.admin, icon: Settings2 }] : []),
      ]
    : [
        {
          id: 'vehicles',
          label: t.nav.myVehicle,
          icon: CarFront,
          badge: snapshot.activeSessions.length,
        },
        { id: 'overview', label: t.nav.overview, icon: LayoutGrid },
        { id: 'history', label: t.nav.history, icon: Receipt },
      ];

  function handleSpotClick(spot: ParkingSpot) {
    if (spot.activeSession && snapshot) {
      const full = snapshot.activeSessions.find(
        (s) => s.id === spot.activeSession?.sessionId
      );
      if (full) {
        setSelectedSession(full);
      }
      return;
    }
    if (spot.status === 'AVAILABLE' && isStaff) {
      setCheckInSpotId(spot.id);
      setCheckInOpen(true);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-20 dark:bg-slate-950 lg:flex lg:pb-0">
      {/* Desktop Left Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:flex">
        <div className="flex items-center gap-2.5 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm shadow-blue-600/30">
            <CarFront className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-extrabold tracking-tight text-slate-900 dark:text-white">
              {t.brandName}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {t.roles[user.role]}
            </p>
          </div>
        </div>

        {/* Active Shift Mini Card */}
        {activeShift ? (
          <div className="mx-4 mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/70">
            <div className="flex items-center justify-between">
              <ShiftBadge shiftType={activeShift.shiftType} locale={locale} compact />
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
            </div>
            <p className="mt-2 truncate text-xs font-bold text-slate-800 dark:text-slate-200">
              {activeShift.operatorName}
            </p>
            <p className="text-[11px] text-slate-500">
              {t.shiftHours[activeShift.shiftType]}
            </p>
          </div>
        ) : null}

        {/* Sidebar Navigation */}
        <nav className="mt-4 flex-1 space-y-1 px-3">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-sm font-bold transition ${
                  active
                    ? 'bg-blue-600 text-white shadow-xs shadow-blue-600/20'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4" />
                  <span>{item.label}</span>
                </span>
                {item.badge !== undefined && item.badge > 0 ? (
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-extrabold ${
                      active
                        ? 'bg-white/20 text-white'
                        : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
                    }`}
                  >
                    {item.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>

        {/* User Profile + Logout */}
        <div className="border-t border-slate-200 p-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-extrabold text-white dark:bg-blue-600">
              {user.fullName
                .split(' ')
                .slice(0, 2)
                .map((w) => w[0])
                .join('')}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-extrabold text-slate-900 dark:text-white">
                {user.fullName}
              </p>
              <p className="truncate text-[11px] text-slate-500">{user.email}</p>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              title={t.signOut}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Sticky App Bar (Mobile + Tablet + Desktop) */}
        <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 px-4 py-3 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/90 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Mobile Brand + Active Shift */}
            <div className="flex items-center gap-2.5 lg:hidden">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-white">
                <CarFront className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-extrabold leading-tight text-slate-900 dark:text-white">
                  {t.brandName}
                </p>
                <p className="text-[10px] font-semibold text-slate-500">
                  {user.fullName} · {t.roles[user.role]}
                </p>
              </div>
            </div>

            {/* Global Search Bar (Desktop/Tablet) */}
            <div className="relative hidden max-w-md flex-1 md:block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t.searchPlaceholder}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs font-medium text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>

            {/* Right Utility Controls */}
            <div className="flex items-center gap-1.5 sm:gap-2">
              {activeShift ? (
                <div className="hidden sm:block lg:hidden">
                  <ShiftBadge shiftType={activeShift.shiftType} locale={locale} compact />
                </div>
              ) : null}

              <button
                type="button"
                onClick={() => void refreshDashboard()}
                aria-label="Refresh"
                className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              >
                <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin text-blue-600' : ''}`} />
              </button>

              <button
                type="button"
                onClick={toggleLocale}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-extrabold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <Globe className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                <span>{locale.toUpperCase()}</span>
              </button>

              <button
                type="button"
                onClick={toggleDarkMode}
                aria-label="Toggle theme"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                {darkMode ? (
                  <Sun className="h-3.5 w-3.5 text-amber-400" />
                ) : (
                  <Moon className="h-3.5 w-3.5 text-indigo-600" />
                )}
              </button>

              {isStaff ? (
                <>
                  <button
                    type="button"
                    onClick={() => setScannerOpen(true)}
                    title={t.scanQrExit}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-extrabold text-slate-700 shadow-2xs transition hover:border-blue-400 hover:text-blue-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 sm:px-3"
                  >
                    <QrCode className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                    <span className="hidden xl:inline">{t.scanQrExit}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCheckInSpotId(null);
                      setCheckInOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2 text-xs font-extrabold text-white shadow-xs shadow-blue-600/25 transition hover:bg-blue-700 sm:px-4"
                  >
                    <Plus className="h-4 w-4" />
                    <span className="hidden sm:inline">{t.registerArrival}</span>
                  </button>
                </>
              ) : null}

              <button
                type="button"
                onClick={handleLogout}
                title={t.signOut}
                className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 lg:hidden"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Mobile Search Input */}
          <div className="relative mt-2.5 md:hidden">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t.searchPlaceholder}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>
        </header>

        {/* Main Scrollable Workspace */}
        <main className="mx-auto w-full max-w-7xl flex-1 space-y-6 p-4 sm:p-6">
          {/* KPI Ribbon */}
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                {t.kpi.availableSpots}
              </p>
              <div className="mt-1.5 flex items-baseline gap-1.5">
                <span className="font-mono text-2xl font-black text-emerald-600 dark:text-emerald-400">
                  {metrics.availableSpots}
                </span>
                <span className="text-xs font-semibold text-slate-400">
                  / {metrics.totalSpots}
                </span>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                {t.kpi.occupiedSpots}
              </p>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="font-mono text-2xl font-black text-blue-600 dark:text-blue-400">
                  {metrics.occupiedSpots}
                </span>
                <span className="rounded-md bg-blue-50 px-1.5 py-0.5 font-mono text-[11px] font-bold text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
                  {metrics.occupancyRate}%
                </span>
              </div>
            </div>

            {isStaff ? (
              <>
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    {t.kpi.totalRevenue}
                  </p>
                  <p className="mt-1.5 font-mono text-2xl font-black text-slate-900 dark:text-white">
                    {formatMoney(metrics.todayRevenue)}
                  </p>
                  <p className="mt-0.5 text-[10px] font-semibold text-slate-500">
                    ☀ {formatMoney(metrics.dayShiftRevenue)} · 🌙 {formatMoney(metrics.nightShiftRevenue)}
                  </p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    {t.kpi.paidPendingExit}
                  </p>
                  <div className="mt-1.5 flex items-baseline gap-2">
                    <span className="font-mono text-2xl font-black text-amber-600 dark:text-amber-400">
                      {metrics.paidPendingExitCount}
                    </span>
                    <span className="text-[11px] font-semibold text-slate-400">
                      {t.kpi.avgStay}: {formatDuration(metrics.averageStayMinutes, locale)}
                    </span>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    {t.activeShift}
                  </p>
                  <div className="mt-2">
                    {activeShift ? (
                      <ShiftBadge shiftType={activeShift.shiftType} locale={locale} />
                    ) : null}
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    {t.nav.myVehicle}
                  </p>
                  <p className="mt-1.5 font-mono text-2xl font-black text-slate-900 dark:text-white">
                    {snapshot.activeSessions.length}
                  </p>
                </div>
              </>
            )}
          </section>

          {/* TAB 1: INTERACTIVE PARKING LOT MAP */}
          {activeTab === 'overview' ? (
            <section className="space-y-4">
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
                <div>
                  <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
                    {t.parkingMap}
                  </h1>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {t.parkingMapSubtitle}
                  </p>
                </div>

                {/* Zone & Status Filters */}
                <div className="flex flex-wrap gap-1.5">
                  {(['ALL', 'A', 'B', 'C'] as const).map((z) => (
                    <button
                      key={z}
                      type="button"
                      onClick={() => setZoneFilter(z)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                        zoneFilter === z
                          ? 'bg-slate-900 text-white dark:bg-blue-600'
                          : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                      }`}
                    >
                      {z === 'ALL'
                        ? t.allZones
                        : z === 'A'
                        ? t.zoneA
                        : z === 'B'
                        ? t.zoneB
                        : t.zoneC}
                    </button>
                  ))}
                </div>
              </div>

              {/* Status Legend / Quick Filter Pills */}
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {(
                  [
                    { id: 'ALL', label: t.allStatuses, dot: 'bg-slate-400' },
                    { id: 'AVAILABLE', label: t.spotStatuses.AVAILABLE, dot: 'bg-emerald-500' },
                    { id: 'OCCUPIED', label: t.spotStatuses.OCCUPIED, dot: 'bg-blue-600' },
                    { id: 'RESERVED', label: t.spotStatuses.RESERVED, dot: 'bg-amber-500' },
                    { id: 'MAINTENANCE', label: t.spotStatuses.MAINTENANCE, dot: 'bg-rose-500' },
                  ] as const
                ).map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setSpotStatusFilter(st.id)}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-bold transition ${
                      spotStatusFilter === st.id
                        ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-950'
                        : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    <span className={`h-2 w-2 rounded-full ${st.dot}`} />
                    <span>{st.label}</span>
                  </button>
                ))}
              </div>

              {/* Parking Grid (Responsive 2 cols on mobile -> 3 on tablet -> 4 on desktop) */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {filteredSpots.map((spot) => {
                  const occ = spot.activeSession;
                  const statusRing =
                    spot.status === 'AVAILABLE'
                      ? 'border-emerald-200 bg-white hover:border-emerald-400 dark:border-emerald-500/25 dark:bg-slate-900'
                      : spot.status === 'OCCUPIED'
                      ? occ?.status === 'PAID'
                        ? 'border-emerald-400 bg-emerald-50/40 ring-1 ring-emerald-400/30 dark:border-emerald-500/50 dark:bg-emerald-500/10'
                        : 'border-blue-300 bg-white hover:border-blue-500 dark:border-blue-500/40 dark:bg-slate-900'
                      : spot.status === 'RESERVED'
                      ? 'border-amber-200 bg-amber-50/50 dark:border-amber-500/30 dark:bg-amber-500/10'
                      : 'border-rose-200 bg-rose-50/50 dark:border-rose-500/30 dark:bg-rose-500/10';

                  return (
                    <button
                      key={spot.id}
                      type="button"
                      onClick={() => handleSpotClick(spot)}
                      className={`group flex flex-col overflow-hidden rounded-2xl border text-left shadow-2xs transition hover:shadow-md ${statusRing}`}
                    >
                      {/* Bay Top Strip */}
                      <div className="flex w-full items-center justify-between px-3 py-2">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-sm font-black text-slate-900 dark:text-white">
                            {spot.code}
                          </span>
                          {spot.spotType === 'EV' ? (
                            <Zap className="h-3.5 w-3.5 text-emerald-500" />
                          ) : null}
                        </div>
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[10px] font-extrabold ${
                            spot.status === 'AVAILABLE'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                              : spot.status === 'OCCUPIED'
                              ? occ?.status === 'PAID'
                                ? 'bg-emerald-600 text-white'
                                : 'bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-300'
                              : spot.status === 'RESERVED'
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                              : 'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300'
                          }`}
                        >
                          {occ?.status === 'PAID' ? t.paidBadge : t.spotStatuses[spot.status]}
                        </span>
                      </div>

                      {/* Bay Body */}
                      {occ ? (
                        <div className="flex flex-1 flex-col">
                          <div className="relative h-24 w-full overflow-hidden bg-slate-900 sm:h-28">
                            <img
                              src={occ.entryPhotoUrl}
                              alt={occ.plate}
                              className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                            />
                            <div className="absolute bottom-1.5 left-1.5">
                              <LicensePlateBadge plate={occ.plate} size="sm" />
                            </div>
                          </div>
                          <div className="space-y-1 p-2.5">
                            <p className="truncate text-xs font-extrabold text-slate-900 dark:text-white">
                              {occ.brand} {occ.model}
                            </p>
                            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                              {occ.ownerName}
                            </p>
                            <div className="flex items-center justify-between pt-1 text-[11px]">
                              <span className="text-slate-400">
                                {formatDateTime(occ.entryTime, locale)}
                              </span>
                              <span className="font-mono font-extrabold text-emerald-600 dark:text-emerald-400">
                                {formatMoney(occ.estimatedTotal)}
                              </span>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-1 flex-col items-center justify-center px-3 py-6 text-center">
                          <div
                            className={`flex h-10 w-10 items-center justify-center rounded-full ${
                              spot.status === 'AVAILABLE'
                                ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300'
                                : spot.status === 'RESERVED'
                                ? 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300'
                                : 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
                            }`}
                          >
                            {spot.status === 'AVAILABLE' ? (
                              <Plus className="h-5 w-5" />
                            ) : (
                              <CarFront className="h-5 w-5 opacity-60" />
                            )}
                          </div>
                          <p className="mt-2 text-xs font-bold text-slate-700 dark:text-slate-300">
                            {t.spotTypes[spot.spotType]} · {t.floor} {spot.floorLevel}
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            {spot.status === 'AVAILABLE' && isStaff
                              ? t.freeSpotAction
                              : spot.notes || t.spotStatuses[spot.status]}
                          </p>
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </section>
          ) : null}

          {/* TAB 2: LIVE ARRIVALS & PARKED VEHICLES WITH PHOTOS */}
          {activeTab === 'vehicles' ? (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
                    {isStaff ? t.activeVehiclesTitle : t.customerActiveTitle}
                  </h1>
                </div>

                {isStaff ? (
                  <div className="flex items-center gap-1.5">
                    {(['ALL', 'DAY', 'NIGHT'] as const).map((sf) => (
                      <button
                        key={sf}
                        type="button"
                        onClick={() => setShiftFilter(sf)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                          shiftFilter === sf
                            ? 'bg-slate-900 text-white dark:bg-blue-600'
                            : 'border border-slate-200 bg-white text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                        }`}
                      >
                        {sf === 'ALL' ? t.allShifts : t.shifts[sf]}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>

              {filteredActiveSessions.length === 0 ? (
                <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-slate-700 dark:bg-slate-900">
                  <CarFront className="mx-auto h-10 w-10 text-slate-300 dark:text-slate-700" />
                  <p className="mt-3 text-sm font-bold text-slate-600 dark:text-slate-400">
                    {isStaff ? t.noActiveVehicles : t.noCustomerVehicles}
                  </p>
                </div>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  {filteredActiveSessions.map((sess) => {
                    const isPaid = sess.status === 'PAID';
                    return (
                      <article
                        key={sess.id}
                        className="group flex flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xs transition hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
                      >
                        {/* Car Arrival Photo */}
                        <div className="relative h-48 overflow-hidden bg-slate-900">
                          <img
                            src={sess.entryPhotoUrl}
                            alt={sess.vehicle.plate}
                            className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                          />
                          <div className="absolute left-3 top-3 flex items-center gap-1.5">
                            <span className="rounded-lg bg-slate-950/85 px-2.5 py-1 font-mono text-xs font-extrabold text-white backdrop-blur-xs">
                              {sess.spot.code}
                            </span>
                            <ShiftBadge shiftType={sess.entryShiftType} locale={locale} compact />
                          </div>
                          <div className="absolute bottom-3 left-3">
                            <LicensePlateBadge plate={sess.vehicle.plate} size="md" />
                          </div>
                          {isPaid ? (
                            <span className="absolute right-3 top-3 rounded-full bg-emerald-500 px-2.5 py-1 text-[11px] font-black text-white shadow-sm">
                              {t.paidBadge}
                            </span>
                          ) : null}
                        </div>

                        {/* Car & Owner Details */}
                        <div className="flex flex-1 flex-col p-4">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                                {sess.vehicle.brand} {sess.vehicle.model}
                              </h3>
                              <p className="text-xs text-slate-500 dark:text-slate-400">
                                {t.vehicleTypes[sess.vehicle.vehicleType]} · {sess.vehicle.color}
                              </p>
                            </div>
                            <span className="font-mono text-lg font-black text-emerald-600 dark:text-emerald-400">
                              {formatMoney(isPaid ? sess.totalAmount : sess.liveQuote.totalAmount)}
                            </span>
                          </div>

                          <div className="mt-3 space-y-1.5 rounded-2xl bg-slate-50 p-3 text-xs dark:bg-slate-950/70">
                            <div className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-200">
                              <User className="h-3.5 w-3.5 text-blue-600" />
                              <span className="truncate">{sess.owner.fullName}</span>
                              <span className="ml-auto font-mono text-[10px] text-slate-400">
                                {sess.owner.documentId}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 text-slate-600 dark:text-slate-400">
                              <Phone className="h-3.5 w-3.5 text-emerald-600" />
                              <span>{sess.owner.phone}</span>
                            </div>
                            <div className="flex items-center justify-between pt-1 text-[11px] text-slate-500">
                              <span className="inline-flex items-center gap-1">
                                <Clock className="h-3.5 w-3.5 text-amber-500" />
                                {formatDateTime(sess.entryTime, locale)}
                              </span>
                              <span className="font-mono font-bold text-slate-700 dark:text-slate-300">
                                {formatDuration(sess.liveQuote.totalMinutes, locale)}
                              </span>
                            </div>
                          </div>

                          {/* Day/Night mini pills if mixed stay */}
                          {sess.liveQuote.dayMinutes > 0 && sess.liveQuote.nightMinutes > 0 ? (
                            <div className="mt-2.5 flex items-center gap-2 text-[11px] font-semibold">
                              <span className="rounded-md bg-amber-50 px-2 py-0.5 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
                                ☀ {formatDuration(sess.liveQuote.dayMinutes, locale)}
                              </span>
                              <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-indigo-800 dark:bg-indigo-500/15 dark:text-indigo-300">
                                🌙 {formatDuration(sess.liveQuote.nightMinutes, locale)}
                              </span>
                            </div>
                          ) : null}

                          <button
                            type="button"
                            onClick={() => setSelectedSession(sess)}
                            className={`mt-4 flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-extrabold text-white transition ${
                              isPaid
                                ? 'bg-emerald-600 hover:bg-emerald-700'
                                : 'bg-blue-600 hover:bg-blue-700'
                            }`}
                          >
                            {isPaid ? <Receipt className="h-4 w-4" /> : <CreditCard className="h-4 w-4" />}
                            <span>{isPaid ? t.viewReceipt : t.inspectAndPay}</span>
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          ) : null}

          {/* TAB 3: DAY & NIGHT SHIFTS CONSOLE (Staff) */}
          {activeTab === 'shifts' && isStaff ? (
            <ShiftConsole
              locale={locale}
              activeShift={activeShift}
              shifts={snapshot.shifts}
              onShiftChanged={() => void refreshDashboard()}
            />
          ) : null}

          {/* TAB 4: HISTORY & RECEIPTS */}
          {activeTab === 'history' ? (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
                  {t.historyTitle}
                </h1>
                {isAdmin ? (
                  <button
                    type="button"
                    onClick={exportHistoryCsv}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-extrabold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    <Download className="h-4 w-4 text-blue-600" />
                    <span>{t.exportCsv}</span>
                  </button>
                ) : null}
              </div>

              {filteredHistory.length === 0 ? (
                <div className="rounded-3xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
                  {t.noHistory}
                </div>
              ) : (
                <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[740px] text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-950/70">
                        <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                          <th className="px-4 py-3 font-bold">{t.plate}</th>
                          <th className="px-4 py-3 font-bold">{t.ownerName}</th>
                          <th className="px-4 py-3 font-bold">{t.assignedSpot}</th>
                          <th className="px-4 py-3 font-bold">{t.activeShift}</th>
                          <th className="px-4 py-3 font-bold">{t.arrivalTime}</th>
                          <th className="px-4 py-3 font-bold">{t.paymentMethod}</th>
                          <th className="px-4 py-3 font-bold">{t.totalPaid}</th>
                          <th className="px-4 py-3 text-right font-bold" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredHistory.map((item) => (
                          <tr
                            key={item.id}
                            className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                          >
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-2.5">
                                <img
                                  src={item.entryPhotoUrl}
                                  alt={item.vehicle.plate}
                                  className="h-10 w-14 rounded-lg object-cover"
                                />
                                <div>
                                  <LicensePlateBadge plate={item.vehicle.plate} size="sm" />
                                  <p className="mt-0.5 text-[11px] text-slate-500">
                                    {item.vehicle.brand} {item.vehicle.model}
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              <p className="font-bold text-slate-900 dark:text-white">
                                {item.owner.fullName}
                              </p>
                              <p className="font-mono text-[11px] text-slate-400">
                                {item.owner.phone}
                              </p>
                            </td>
                            <td className="px-4 py-3 font-mono font-bold text-slate-700 dark:text-slate-300">
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="h-3.5 w-3.5 text-blue-500" />
                                {item.spot.code}
                              </span>
                            </td>
                            <td className="px-4 py-3">
                              <ShiftBadge shiftType={item.entryShiftType} locale={locale} compact />
                            </td>
                            <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                              <p>{formatDateTime(item.entryTime, locale)}</p>
                              <p className="text-[10px] text-slate-400">
                                {formatDuration(item.dayMinutes + item.nightMinutes, locale)}
                              </p>
                            </td>
                            <td className="px-4 py-3 font-semibold text-slate-700 dark:text-slate-300">
                              {item.payment ? t.paymentMethods[item.payment.method] : '—'}
                            </td>
                            <td className="px-4 py-3 font-mono text-sm font-extrabold text-emerald-600 dark:text-emerald-400">
                              {formatMoney(item.totalAmount)}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <button
                                type="button"
                                onClick={() => setSelectedSession(item)}
                                className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-bold text-slate-800 hover:bg-blue-600 hover:text-white dark:bg-slate-800 dark:text-slate-200"
                              >
                                <Receipt className="h-3.5 w-3.5" />
                                <span>{t.viewReceipt}</span>
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </section>
          ) : null}

          {/* TAB 5: ADMIN SETTINGS (Admin only) */}
          {activeTab === 'admin' && isAdmin ? (
            <section className="space-y-4">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-blue-600" />
                <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
                  {t.nav.admin}
                </h1>
              </div>
              <AdminSettingsView
                locale={locale}
                tariffs={snapshot.tariffs}
                spots={snapshot.spots}
                users={snapshot.users ?? []}
                auditLogs={snapshot.auditLogs ?? []}
                currentUserId={user.id}
                onRefresh={() => void refreshDashboard()}
              />
            </section>
          ) : null}
        </main>
      </div>

      {/* Mobile & Tablet Bottom Navigation Bar */}
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 px-2 py-1.5 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95 lg:hidden">
        <div className="mx-auto flex max-w-lg items-center justify-around">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative flex flex-col items-center gap-0.5 rounded-xl px-2.5 py-1 text-[10px] font-bold transition ${
                  active
                    ? 'text-blue-600 dark:text-blue-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="h-5 w-5" />
                <span className="max-w-[72px] truncate">{item.label}</span>
                {item.badge !== undefined && item.badge > 0 ? (
                  <span className="absolute right-1 top-0 flex h-4 min-w-4 items-center justify-center rounded-full bg-blue-600 px-1 font-mono text-[9px] font-black text-white">
                    {item.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Modals */}
      {checkInOpen && isStaff ? (
        <CheckInModal
          locale={locale}
          spots={snapshot.spots}
          activeShift={activeShift}
          initialSpotId={checkInSpotId}
          onClose={() => {
            setCheckInOpen(false);
            setCheckInSpotId(null);
          }}
          onSuccess={() => void refreshDashboard()}
        />
      ) : null}

      {scannerOpen && isStaff ? (
        <QrScannerModal
          locale={locale}
          onClose={() => setScannerOpen(false)}
          onSessionFound={(found) => setSelectedSession(found)}
        />
      ) : null}

      {selectedSession ? (
        <VehicleDetailModal
          session={selectedSession}
          locale={locale}
          userRole={user.role}
          onClose={() => setSelectedSession(null)}
          onUpdated={(updated) => {
            setSelectedSession(updated);
            void refreshDashboard();
          }}
        />
      ) : null}
    </div>
  );
}
