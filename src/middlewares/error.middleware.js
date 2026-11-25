import { z } from 'zod';
import mongoose from 'mongoose';
export default (error, req, res, next) => {
  if (res.headersSent) return next(error);
  const status = error.status || (error instanceof z.ZodError ? 400 : error.code === 11000 ? 409 : error instanceof mongoose.Error.VersionError ? 409 : error instanceof mongoose.Error.ValidationError ? 400 : error.code === 'LIMIT_FILE_SIZE' ? 413 : 500);
  const message = error instanceof z.ZodError ? error.issues[0].message : error.code === 11000 ? 'A record with those details already exists.' : status === 500 ? 'Something went wrong. Please try again.' : error.message;
  if (status === 500) console.error(error);
  res.status(status).json({
    error: message
  });
};
