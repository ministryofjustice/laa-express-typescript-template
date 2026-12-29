import type { Request, Response, NextFunction } from 'express';
import { randomUUID } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';

interface RequestContext {
  correlationId: string;
}

/** Backward-compatible header used to return the correlation ID */
export const CORRELATION_ID_HEADER = 'X-Correlation-ID';

/** Preferred incoming and outbound header for cross-service correlation */
export const REQUEST_ID_HEADER = 'X-Request-ID';

/** Header used by Cloud Platform services to pass the request ID */
export const REQUEST_ID_FROM_CLA = 'request_id';

const MAX_REQUEST_ID_LENGTH = 128;
const MIN_REQUEST_ID_LENGTH = 1;
const ALLOWED_REQUEST_ID_CHARACTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789._-';

const asyncLocalStorage = new AsyncLocalStorage<RequestContext>();

/**
 * Find and validate an incoming correlation ID.
 * @param {Request} req - Express request object
 * @returns {string | undefined} Valid incoming request ID
 */
export function getIncomingRequestId(req: Request): string | undefined {
  const candidates = [
    req.header(REQUEST_ID_HEADER),
    req.header(REQUEST_ID_FROM_CLA),
    req.header(CORRELATION_ID_HEADER),
  ];
  return candidates.find((candidate) =>
    candidate !== undefined
    && candidate.length <= MAX_REQUEST_ID_LENGTH
    && candidate.length >= MIN_REQUEST_ID_LENGTH
    && candidate.split('').every((character) => ALLOWED_REQUEST_ID_CHARACTERS.includes(character))
  );
}

/**
 * Middleware to generate a correlation ID for each request, store it for the request's lifetime
 * and return it in the response header.
 * @param {Request} req - Express request object
 * @param {Response} res - Express response object
 * @param {NextFunction} next - Express next middleware function
 * @returns {void}
 */
export function correlationIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const context: RequestContext = {
    correlationId: getIncomingRequestId(req) ?? randomUUID(),
  };
  const { correlationId } = context;

  req.headers[REQUEST_ID_HEADER.toLowerCase()] = correlationId;
  res.setHeader(REQUEST_ID_HEADER, correlationId);
  res.setHeader(CORRELATION_ID_HEADER, correlationId);

  asyncLocalStorage.run(context, () => {
    next();
  });
}

/**
 * Get the current request context
 * @returns {RequestContext | undefined} The current request context
 */
export function getRequestContext(): RequestContext | undefined {
  return asyncLocalStorage.getStore();
}

/**
 * Get the correlation ID for the current request
 * @returns {string | undefined} The correlation ID
 */
export function getCorrelationId(): string | undefined {
  return getRequestContext()?.correlationId;
}
