import type { SVGProps } from 'react';

interface BlurIconProps extends Omit<SVGProps<SVGSVGElement>, 'width' | 'height'> {
  size?: number | string;
  strokeWidth?: number | string;
}

/** Water drop with a dotted, softened core: the Blur / Lens Blur tool. */
export default function BlurIcon({ size = 24, strokeWidth = 2, ...props }: BlurIconProps) {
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
      <path d="M12 2.8s-6.4 6.6-6.4 11a6.4 6.4 0 0 0 12.8 0c0-4.4-6.4-11-6.4-11z" />
      <circle cx="12" cy="14.2" r="2.6" strokeDasharray="1.1 2.1" />
      <circle cx="12" cy="14.2" r="0.6" fill="currentColor" stroke="none" />
    </svg>
  );
}
