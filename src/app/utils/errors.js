const { isDeviceNotFoundResponse } = require('../domain/capability-rules');

class ApplicationError extends Error {
  constructor(message, { code = 'APPLICATION_ERROR', details, retryable = false } = {}) {
    super(message);
    this.name = this.constructor.name;
    this.code = code;
    this.details = details;
    this.retryable = retryable;
  }
}

class ValidationError extends ApplicationError {
  constructor(message, details) {
    super(message, { code: 'VALIDATION_ERROR', details, retryable: false });
  }
}

class NotFoundError extends ApplicationError {
  constructor(message, { details, response } = {}) {
    super(message, { code: 'NOT_FOUND', details, retryable: false });
    this.status = 404;
    this.response = response;
  }
}

class InfrastructureError extends ApplicationError {
  constructor(message, { details, status } = {}) {
    super(message, {
      code: 'INFRASTRUCTURE_ERROR',
      details,
      retryable:
        status === undefined ||
        status === null ||
        status === 408 ||
        status === 429 ||
        status >= 500,
    });
    this.status = status;
  }
}

function getHttpStatus(error) {
  return error?.status ?? error?.response?.status;
}

function isNotFoundError(error) {
  return getHttpStatus(error) === 404;
}

function toInfrastructureError(error, message, details) {
  if (error instanceof ApplicationError) return error;

  const status = getHttpStatus(error);
  const response =
    status === 404 && isDeviceNotFoundResponse(error?.response?.data)
      ? 'device not found'
      : undefined;
  if (status === 404) {
    return new NotFoundError(message, { details, response });
  }
  return new InfrastructureError(message, { details, status });
}

module.exports = {
  ApplicationError,
  ValidationError,
  NotFoundError,
  InfrastructureError,
  getHttpStatus,
  isNotFoundError,
  toInfrastructureError,
};
