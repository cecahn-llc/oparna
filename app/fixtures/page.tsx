import { notFound } from 'next/navigation';

import { Fixtures } from './Fixtures';

/**
 * The design-system review surface — development only. A production build answers 404, so the
 * route is never part of what a running oparna serves.
 */
export default function FixturesPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <Fixtures />;
}
