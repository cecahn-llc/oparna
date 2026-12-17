/**
 * The most items one bulk action takes (#58).
 *
 * Shared by the bar and the server action, so the client stops a selection at the cap and the
 * server's slice can never quietly drop a tick the bar said it would act on.
 */
export const BULK_LIMIT = 50;
