import { AppShell } from '@/components/AppShell';

/** Shared chrome for Settings → Repos — the navigation drawer. See `components/AppShell`. */
export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <AppShell>{children}</AppShell>;
}
