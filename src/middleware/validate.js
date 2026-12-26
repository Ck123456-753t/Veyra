export function validate(schema, source = 'body') {
  return (req, _res, next) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      const error = new Error('Request validation failed');
      error.statusCode = 400;
      error.code = 'VALIDATION_ERROR';
      error.details = result.error.flatten();
      return next(error);
    }
    req[source] = result.data;
    next();
  };
}