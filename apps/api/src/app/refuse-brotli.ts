import type { RequestHandler } from 'express';

/**
 * Goes before the body parsers, which decode a body before anyone signs in: a crafted
 * Brotli body can take over an unpatched decoder (CVE-2026-111497).
 */
export function refuseBrotli(): RequestHandler {
  return (req, res, next) => {
    if (/\bbr\b/i.test(req.headers['content-encoding'] ?? '')) {
      res.sendStatus(415);
      return;
    }
    next();
  };
}
