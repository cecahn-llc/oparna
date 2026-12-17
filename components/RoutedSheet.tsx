'use client';

import { useRouter } from 'next/navigation';

import { Sheet } from './Sheet';

export type RoutedSheetProps = {
  title: string;
  /** Where Close goes. The sheet is a URL state, so closing it is a navigation. */
  closeHref: string;
  children: React.ReactNode;
  bodyPaddingBottom?: number;
  /** Passed through to `Sheet` — a bar pinned under the body. */
  footer?: React.ReactNode;
};

/**
 * `Sheet` with its `onClose` wired to the router.
 *
 * The whole sheet layer is URL state — `?item=…&picker=…` — matching the `?open=<group>` idiom the
 * list already uses. That is what keeps `/issues` a server component: this is the only client
 * boundary, it holds no state of its own, and everything inside it arrives as server-rendered
 * `children`.
 *
 * `replace` rather than `push` so a picker does not stack history entries. Opening a sheet, trying
 * three statuses and closing should leave you where you started, not five taps deep.
 */
export function RoutedSheet({
  title,
  closeHref,
  children,
  bodyPaddingBottom,
  footer,
}: RoutedSheetProps) {
  const router = useRouter();

  return (
    <Sheet
      title={title}
      onClose={() => router.replace(closeHref, { scroll: false })}
      bodyPaddingBottom={bodyPaddingBottom}
      footer={footer}
    >
      {children}
    </Sheet>
  );
}
