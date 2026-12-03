// Express error request handler type definition
import { ErrorRequestHandler, NextFunction, Request, Response } from 'express';
// Environment config to conditionally show stack traces in development
import { env } from '../config/env.js';

// Zod error class for runtime schema validation errors
import { ZodError } from 'zod';

// TypeScript Concept: ErrorRequestHandler
// In express an error handler must have exactly 4 arguments (err, req, res, next)
export const errorHandler: ErrorRequestHandler = (
  err: any,
  req: Request,
  res: Response,
  next: NextFunction
): void => {
  // Handle Zod schema validation errors cleanly with status 400
  if (err instanceof ZodError || err.name === 'ZodError') {
    const formattedMessage = err.issues
      ? err.issues.map((i: any) => `${i.path.length ? i.path.join('.') + ': ' : ''}${i.message}`).join(', ')
      : 'Validation failed for request payload';

    res.status(400).json({
      error: 'Validation Error',
      message: formattedMessage,
      details: err.issues,
    });
    return;
  }

  const statusCode = err.statusCode || err.status || 500;
  const hideInternalDetails =
    (env.NODE_ENV === 'production' || env.NODE_ENV === 'staging') && statusCode >= 500;
  const rawMessage = err.message || 'Internal Server Error';
  const publicMessage = hideInternalDetails ? 'Internal Server Error' : rawMessage;

  console.error('Unhandled Application Error:', {
    statusCode,
    name: err?.name,
    message: rawMessage,
  });

  // returns: json object response without exposing internal stack traces or DB internals in prod/staging
  res.status(statusCode).json({
    error: hideInternalDetails ? 'InternalServerError' : err.name || 'Error',
    message: publicMessage,
    ...(env.NODE_ENV === 'development' && { stack: err.stack }),
  });
};
