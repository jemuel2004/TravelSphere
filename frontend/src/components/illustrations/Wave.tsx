import { cn } from '@/components/ui/cn';

/**
 * A band of waves in the current text colour, to join a section to the one above or below it (`flip` turns it
 * upside down). Stretches to the full width; set the height with a class.
 */
export function Wave({ className, flip, layered = true }: { className?: string; flip?: boolean; layered?: boolean }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 1440 80"
      preserveAspectRatio="none"
      className={cn('block h-10 w-full sm:h-14', flip && 'rotate-180', className)}
      fill="currentColor"
    >
      {layered && (
        <path
          opacity="0.35"
          d="M0 34c120-22 240-22 360 0s240 22 360 0 240-22 360 0 240 22 360 0v46H0z"
        />
      )}
      <path d="M0 48c120-20 240-20 360 0s240 20 360 0 240-20 360 0 240 20 360 0v32H0z" />
    </svg>
  );
}
