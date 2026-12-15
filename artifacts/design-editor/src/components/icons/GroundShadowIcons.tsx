import type { SVGProps } from 'react';

interface GroundShadowIconProps extends Omit<SVGProps<SVGSVGElement>, 'width' | 'height'> {
  size?: number | string;
  strokeWidth?: number | string;
}

function IconFrame({ size = 24, strokeWidth = 2, children, ...props }: GroundShadowIconProps) {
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
      {children}
    </svg>
  );
}

/** Standing object with a flat elliptical contact shadow on the floor. */
export function ContactShadowIcon(props: GroundShadowIconProps) {
  return (
    <IconFrame {...props}>
      <rect x="8" y="3" width="8" height="12" rx="2" />
      <ellipse cx="12" cy="19" rx="8" ry="2.5" />
      <ellipse cx="12" cy="19" rx="4" ry="1.1" opacity="0.5" />
    </IconFrame>
  );
}

/** Object with a skewed silhouette projected onto the floor. */
export function CastShadowIcon(props: GroundShadowIconProps) {
  return (
    <IconFrame {...props}>
      <rect x="4" y="3" width="7" height="11" rx="1.5" />
      <path d="M4 14h7l9 6.5H13z" opacity="0.6" />
    </IconFrame>
  );
}
