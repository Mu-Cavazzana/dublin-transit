import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function Stroke({ size = 20, children, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

export const SearchIcon = (props: IconProps) => (
  <Stroke strokeWidth="2.4" {...props}>
    <circle cx="11" cy="11" r="7" />
    <path d="M20 20l-3.5-3.5" />
  </Stroke>
);

export const BackIcon = (props: IconProps) => (
  <Stroke strokeWidth="2.4" {...props}>
    <path d="M19 12H5M11 6l-6 6 6 6" />
  </Stroke>
);

export const ChevronIcon = (props: IconProps) => (
  <Stroke {...props}>
    <path d="M9 5l7 7-7 7" />
  </Stroke>
);

export const CloseIcon = (props: IconProps) => (
  <Stroke strokeWidth="2.4" {...props}>
    <path d="M6 6l12 12M18 6L6 18" />
  </Stroke>
);

export const BellIcon = ({ filled = false, ...props }: IconProps & { filled?: boolean }) => (
  <Stroke fill={filled ? 'currentColor' : 'none'} {...props}>
    <path d="M6 16V10.5a6 6 0 0 1 12 0V16l2 2.5H4z" />
    <path d="M10 21.5h4" />
  </Stroke>
);

export const BusIcon = (props: IconProps) => (
  <Stroke {...props}>
    <rect x="5" y="4" width="14" height="13" rx="3" />
    <path d="M5 11h14M8 20l1-3M16 20l-1-3" />
  </Stroke>
);

export const TramIcon = (props: IconProps) => (
  <Stroke {...props}>
    <rect x="6" y="6" width="12" height="11" rx="3" />
    <path d="M6 12h12M9 20l1-3M15 20l-1-3M9 3h6M12 3v3" />
  </Stroke>
);

export const MapIcon = (props: IconProps) => (
  <Stroke {...props}>
    <path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2z" />
    <path d="M9 4v14M15 6v14" />
  </Stroke>
);

export const LocateIcon = ({ size = 20, ...props }: IconProps) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="currentColor"
    aria-hidden="true"
    {...props}
  >
    <path d="M21 3L3 10.5l7.2 2.3L12.5 20z" />
  </svg>
);

export const PinIcon = ({ size = 18, ...props }: IconProps) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="currentColor"
    aria-hidden="true"
    {...props}
  >
    <path d="M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z" />
  </svg>
);

export const StarIcon = ({
  size = 18,
  filled = false,
  ...props
}: IconProps & { filled?: boolean }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill={filled ? 'currentColor' : 'none'}
    stroke="currentColor"
    strokeWidth="2"
    strokeLinejoin="round"
    aria-hidden="true"
    {...props}
  >
    <path d="M12 3.5l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.8l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z" />
  </svg>
);
