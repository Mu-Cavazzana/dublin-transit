export function Logo() {
  return (
    <div className="flex items-center gap-2.5">
      <span className="flex size-9 items-center justify-center rounded-[10px] bg-ink">
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="text-bus"
          aria-hidden="true"
        >
          <rect x="4" y="3" width="16" height="15" rx="3" />
          <path d="M4 11h16M8 21l1-3M16 21l-1-3" />
        </svg>
      </span>
      <span className="font-display text-[19px] font-bold tracking-tight">Dublin Transit</span>
    </div>
  );
}
