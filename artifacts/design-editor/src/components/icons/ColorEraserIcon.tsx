import type { SVGProps } from 'react';

interface ColorEraserIconProps extends Omit<SVGProps<SVGSVGElement>, 'width' | 'height'> {
  size?: number | string;
  strokeWidth?: number | string;
}

/** Colour droplet struck through: erase a specific colour (vs. the plain Eraser). */
export default function ColorEraserIcon({ size = 24, strokeWidth = 2, ...props }: ColorEraserIconProps) {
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
      <path d="M12 3.5s-6 6.3-6 10.3a6 6 0 0 0 12 0C18 9.8 12 3.5 12 3.5z" />
      <path d="M3.5 3.5l17 17" />
    </svg>
  );
}
