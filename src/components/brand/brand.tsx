import { cn } from "@/lib/utils";
import { product } from "@/lib/product";

/** The AW monogram. It takes the current text color. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 96 40"
      aria-hidden
      focusable="false"
      className={cn("brand-mark", className)}
    >
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M1 40Q0 40 .6 38.5L18 2Q19 0 21 0H33Q35 0 36 2L47 25 54.5 10Q55 9 56.5 9H63Q64 9 65 11L71 24 81 2Q82 0 84 0H94Q96 0 95 2L78 38Q77 40 75 40H66Q64.5 40 63.5 38L59 28 54 38Q53 40 51 40H42Q40 40 39 38L36 31H18L14.5 38.5Q14 40 12 40ZM22.3 21.5H31.7L27 11Z"
      />
    </svg>
  );
}

/** The monogram and lowercase wordmark, announced as the product name. */
export function Brand({ wordmarkClassName }: { wordmarkClassName?: string }) {
  return (
    <span className="brand">
      <BrandMark />
      <span aria-hidden className={cn("brand-wordmark", wordmarkClassName)}>
        {product.wordmark}
      </span>
      <span className="sr-only">{product.name}</span>
    </span>
  );
}
