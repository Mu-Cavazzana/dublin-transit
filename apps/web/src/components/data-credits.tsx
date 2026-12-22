import Link from 'next/link';

/** Names who provides the data. The NTA asks for it wherever its data is shown. */
export function DataCredits() {
  return (
    <p className="text-[13px] text-muted">
      Data from the National Transport Authority and Transport Infrastructure Ireland, provided “as
      is”.{' '}
      <Link href="/credits" className="whitespace-nowrap underline underline-offset-2">
        Credits and privacy
      </Link>
    </p>
  );
}
