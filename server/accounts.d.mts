import type { IncomingMessage, ServerResponse } from 'node:http';
declare const backendBrand: unique symbol;
type Backend = { [backendBrand]: true };
export function accountBackend(env: Record<string, string | undefined>): Backend | null;
export function accountMiddleware(backend: Backend | null, options?: { origin?: string; secure?: boolean; trustedProxy?: boolean }): (req: IncomingMessage, res: ServerResponse, next: () => void) => Promise<void>;
export function normalizeUsername(value: unknown): string | null;
