import type { SVGProps } from 'react';

interface ShadowIconProps extends Omit<SVGProps<SVGSVGElement>, 'width' | 'height'> {
  size?: number | string;
  strokeWidth?: number | string;
}

/** Object square with an offset drop shadow trailing to the lower right. */
export default function ShadowIcon({ size = 24, strokeWidth = 2, ...props }: ShadowIconProps) {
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
      <rect x="3" y="3" width="12" height="12" rx="2" />
      <path d="M19 9v8a2 2 0 0 1-2 2H9" />
      <path d="M21 13v4a4 4 0 0 1-4 4h-4" opacity="0.5" />
    </svg>
  );
}
