/** Offset "double T": a front letter over its dimmed depth copy. */
export default function TextEffectIcon({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M8 10h13M14.5 10v11" opacity={0.45} />
      <path d="M3 4h13M9.5 4v12" />
    </svg>
  );
}
