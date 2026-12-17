import { safeNext } from '@/lib/auth';

export const dynamic = 'force-dynamic';

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

function one(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

/**
 * Sign in: one field, the `OPARNA_TOKEN` from `.env`. A plain HTML form posting to a route handler,
 * so it works before any JavaScript loads and needs no server action (the gate lets no action
 * through unsigned).
 */
export default async function SignInPage({ searchParams }: Props) {
  const params = await searchParams;
  const next = safeNext(one(params.next));
  const wrong = one(params.error) === '1';

  return (
    <main className="flex flex-1 items-center justify-center px-[20px] py-[48px]">
      <form
        method="post"
        action="/api/signin"
        className="flex w-full max-w-[360px] flex-col gap-[14px] rounded-[10px] border border-border-strong p-[20px]"
      >
        <h1 className="text-[18px] font-semibold">Sign in to oparna</h1>
        <p className="text-[13px] text-text-dim">
          Enter the <code className="font-mono">OPARNA_TOKEN</code> from this machine’s <code className="font-mono">.env</code>.
          This browser stays signed in until the token changes or you sign out.
        </p>
        <input type="hidden" name="next" value={next} />
        <label className="flex flex-col gap-[6px] text-[13px] font-medium">
          Token
          <input
            name="token"
            type="password"
            autoComplete="current-password"
            required
            autoFocus
            className="rounded-[6px] border border-border-strong bg-transparent px-[10px] py-[8px] font-mono text-[14px]"
          />
        </label>
        {wrong ? (
          <p role="alert" className="text-[13px] text-red-400">
            That isn’t the token. Check <code className="font-mono">OPARNA_TOKEN</code> in .env.
          </p>
        ) : null}
        <button
          type="submit"
          className="cursor-pointer rounded-[6px] border border-border-strong px-[12px] py-[8px] text-[14px] font-medium text-accent"
        >
          Sign in
        </button>
      </form>
    </main>
  );
}
