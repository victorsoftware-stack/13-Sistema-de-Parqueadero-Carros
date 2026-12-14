import React from 'react';
import { getAuthenticatedUser } from '@/infrastructure/security/auth';
import { getDashboardSnapshot } from '@/infrastructure/repositories/parking-repository';
import { ParkingAppShell } from '@/components/ParkingAppShell';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const user = await getAuthenticatedUser();
  const initialSnapshot = user ? getDashboardSnapshot(user) : null;
  return <ParkingAppShell initialSnapshot={initialSnapshot} />;
}
