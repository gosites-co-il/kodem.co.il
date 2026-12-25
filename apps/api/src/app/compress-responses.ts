import compression from 'compression';
import type { RequestHandler } from 'express';

/**
 * Compresses here and not only in the web app: on Azure an answer of more than
 * 64 KB stops halfway between the API and the web app, and never ends.
 */
export function compressResponses(): RequestHandler {
  return compression();
}
