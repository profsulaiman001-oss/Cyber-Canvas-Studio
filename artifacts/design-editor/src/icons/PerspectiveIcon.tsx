import type { SVGProps } from 'react';

interface PerspectiveIconProps extends Omit<SVGProps<SVGSVGElement>, 'width' | 'height'> {
  size?: number | string;
  strokeWidth?: number | string;
}

/** Perspective-grid trapezoid: converging verticals and a foreshortened mid line. */
export default function PerspectiveIcon({ size = 24, strokeWidth = 2, ...props }: PerspectiveIconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      <path d="M7 5h10l4 14H3z" />
      <path d="M10.33 5 9 19" />
      <path d="M13.67 5 15 19" />
      <path d="M5 12h14" />
    </svg>
  );
}
