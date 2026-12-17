'use client';

import { useFormStatus } from 'react-dom';

import { PrimaryCta } from './PrimaryCta';

/**
 * A PrimaryCta that submits its form and says so while the action runs — Add repo's Check and Add,
 * each of which waits on GitHub and would otherwise look untouched long enough to be pressed twice.
 */
export function SubmitCta({
  label,
  pendingLabel,
  icon,
}: {
  label: string;
  pendingLabel: string;
  icon?: React.ReactNode;
}) {
  const { pending } = useFormStatus();
  return (
    <PrimaryCta
      type="submit"
      disabled={pending}
      label={pending ? pendingLabel : label}
      icon={icon}
      className={pending ? 'opacity-60' : 'cursor-pointer'}
    />
  );
}
