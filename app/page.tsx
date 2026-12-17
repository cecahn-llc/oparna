import { redirect } from 'next/navigation';

/**
 * The list is the product, so it is what the app opens on.
 *
 * The scaffold's boot screen has served its purpose; a credential or database problem now surfaces
 * on the list itself (as an empty state or the failed-poll strip) rather than on a separate page
 * nobody would navigate to.
 */
export default function Home() {
  redirect('/issues');
}
