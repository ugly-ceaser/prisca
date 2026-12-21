/** The wordmark in ink, for the pale studio walls. */
export function Logo({ alt = "Prisca" }: { alt?: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- a small SVG needs no optimising
  return <img src="/brand/logo-dark.svg" alt={alt} width={131} height={40} />;
}
