import { Logo } from '@/components/logo';
import { StopSearch } from '@/components/stop-search';

export default function HomePage() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-5 px-5 pt-7 pb-10">
      <header>
        <Logo />
      </header>
      <h1 className="font-display text-[30px] leading-[1.1] font-semibold tracking-tight">
        Where are you
        <br />
        catching it from?
      </h1>
      <StopSearch />
    </main>
  );
}
