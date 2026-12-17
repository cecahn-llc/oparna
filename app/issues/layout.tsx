import { AppShell } from '@/components/AppShell';

/** Shared chrome for the issues plane — the navigation drawer. See `components/AppShell`. */
export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <AppShell>{children}</AppShell>;
}
