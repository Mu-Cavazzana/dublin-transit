/** Buttons that show the arrivals of a single line, or of all of them. */
export function LineFilter({
  lines,
  chosen,
  onChoose,
}: {
  lines: string[];
  /** The only line on the page, or null for all of them. */
  chosen: string | null;
  onChoose: (line: string | null) => void;
}) {
  return (
    // On a phone it is one row that scrolls sideways, up to the edges of the screen.
    <div
      role="group"
      aria-label="Show only one line"
      className="-mx-4 flex shrink-0 [scrollbar-width:none] gap-2 overflow-x-auto px-4 md:flex-wrap"
    >
      {[null, ...lines].map((line) => {
        const isChosen = line === chosen;
        return (
          <button
            key={line ?? 'all'}
            type="button"
            aria-pressed={isChosen}
            // A second tap on the same line shows all of them again.
            onClick={() => onChoose(isChosen ? null : line)}
            className={`h-11 min-w-13 shrink-0 rounded-full px-4 font-display text-[15px] font-bold ${
              isChosen ? 'bg-ink text-white' : 'bg-surface'
            }`}
          >
            {line ?? 'All'}
          </button>
        );
      })}
    </div>
  );
}
