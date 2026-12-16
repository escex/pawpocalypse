export function getAllowedOrigins(): string[] {
  return (process.env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export function isOriginAllowed(origin: string | null | undefined): boolean {
  if (!origin) return true;
  const allowed = getAllowedOrigins();
  if (allowed.length === 0 || allowed.includes('*')) return true;
  return allowed.includes(origin);
}

export function corsOriginFor(origin: string | undefined): string | null {
  const allowed = getAllowedOrigins();
  if (allowed.length === 0 || allowed.includes('*')) return origin ?? '*';
  if (origin && allowed.includes(origin)) return origin;
  return null;
}

export function serverPort(): number {
  const parsed = Number.parseInt(process.env.PORT ?? '2567', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 2567;
}
