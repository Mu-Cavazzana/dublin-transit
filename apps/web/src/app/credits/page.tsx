import type { Metadata } from 'next';
import Link from 'next/link';
import { BackIcon } from '@/components/icons';

export const metadata: Metadata = { title: 'Credits and privacy' };

/** Who provides the data, as their licences ask, and what the app does with the user's own. */
export default function CreditsPage() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col px-4 pt-4 pb-8">
      <header className="flex items-center gap-2">
        <Link
          href="/"
          aria-label="Back to the map"
          className="-ml-2 flex size-11 items-center justify-center rounded-full hover:bg-surface"
        >
          <BackIcon size={24} />
        </Link>
        <h1 className="font-display text-xl font-bold">Credits and privacy</h1>
      </header>

      <Section title="Where the data comes from">
        <Item title="Timetables and live bus times">
          From the <A href="https://www.nationaltransport.ie">National Transport Authority (NTA)</A>
          , licensed under <LicenceLink />. The data is provided “as is” and the NTA is not
          responsible for any errors or inaccuracies.
        </Item>
        <Item title="Luas stops and live times">
          From{' '}
          <A href="https://data.gov.ie/en_GB/dataset/luas-forecasting-api">
            Transport Infrastructure Ireland (TII)
          </A>
          , licensed under <LicenceLink />.
        </Item>
        <Item title="Map">
          From <A href="https://openfreemap.org">OpenFreeMap</A>, ©{' '}
          <A href="https://www.openmaptiles.org">OpenMapTiles</A>, with data from{' '}
          <A href="https://www.openstreetmap.org/copyright">OpenStreetMap</A>.
        </Item>
        <Item title="About this app">
          It picks which operators to show and works out each arrival from the timetable and the
          live times. It is an independent project, with no connection to the NTA, TII or the
          transport operators.
        </Item>
      </Section>

      <Section title="Your privacy">
        <Item title="No account and no tracking">
          The app has no accounts, cookies, ads or analytics.
        </Item>
        <Item title="Saved stops">
          They stay in this browser. To show the next bus at each one, the app asks its server for
          the arrivals at those stops, without saying who you are.
        </Item>
        <Item title="Last place on the map">
          This browser remembers the part of the map that you saw last, to open it there the next
          time. If you tapped Nearby, that can be where you were.
        </Item>
        <Item title="Without a connection">
          This browser also keeps the last times of each saved stop, and the page that shows them
          when the app cannot reach its server. Removing a stop deletes its times. Clearing the data
          of this site deletes everything.
        </Item>
        <Item title="“Time to leave” alerts">
          When you ask for one, the server keeps the bus or tram, the stop, how long you walk and
          the address that your browser gives for notifications, which does not say who you are. It
          deletes all of this when it sends the notification, when you cancel the alert or when the
          bus or tram is gone. Google, Apple, Mozilla or Microsoft, depending on your browser,
          delivers the notification encrypted and cannot read it. This browser remembers your alerts
          until they are over, and how long your last walk was.
        </Item>
        <Item title="Your location">
          The app asks for it only when you tap Nearby or the location button. The map then moves to
          where you are, so the app’s server and OpenFreeMap learn which area is on your screen.
        </Item>
        <Item title="Loading the map">
          Your browser gets it from OpenFreeMap, which sees your IP address, as any site you open
          does. See its <A href="https://openfreemap.org/privacy/">privacy policy</A>.
        </Item>
        <Item title="Server">
          It keeps no list of visits. So that nobody can overload it, it counts the requests from
          each IP address, only in its memory, and forgets them within two minutes. When something
          fails, its error log can include your IP address and the page you asked for.
        </Item>
      </Section>

      <p className="pt-5 text-[15px] text-muted">
        The code is open. You can check all of this{' '}
        <A href="https://github.com/Mu-Cavazzana/dublin-transit">on GitHub</A>.
      </p>
    </main>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col pt-5">
      <h2 className="font-display text-lg font-bold">{title}</h2>
      {children}
    </section>
  );
}

function Item({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 border-b border-line py-3">
      <h3 className="font-semibold">{title}</h3>
      <p className="text-[15px] text-muted">{children}</p>
    </div>
  );
}

function A({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} className="text-ink underline underline-offset-2">
      {children}
    </a>
  );
}

function LicenceLink() {
  return <A href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</A>;
}
