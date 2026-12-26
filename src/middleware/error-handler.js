export function errorHandler(error, req, res, _next) {
  const isCastError = error.name === 'CastError';
  const isDuplicate = error.code === 11000;
  const status = error.statusCode || (error.name === 'ZodError' || isCastError || isDuplicate ? 400 : 500);
  const code = error.code || (error.name === 'ZodError' ? 'VALIDATION_ERROR' : isCastError ? 'INVALID_IDENTIFIER' : isDuplicate ? 'DUPLICATE_RESOURCE' : 'INTERNAL_ERROR');
  if (status >= 500) req.log?.error({ err: error }, 'request failed');
  res.status(status).json({
    error: { code, message: status >= 500 ? 'An unexpected error occurred' : error.message, details: error.details }
  });
}