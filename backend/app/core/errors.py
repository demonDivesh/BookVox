class AppError(Exception):
    status_code = 400
    code = "bad_request"

    def __init__(self, message: str, *, code: str | None = None, status_code: int | None = None,
                 details: dict | None = None, headers: dict[str, str] | None = None):
        super().__init__(message)
        self.message = message
        self.code = code or self.code
        self.status_code = status_code or self.status_code
        self.details = details
        self.headers = headers


class NotFound(AppError):
    status_code, code = 404, "not_found"


class Unprocessable(AppError):
    status_code, code = 422, "unprocessable"


class PayloadTooLarge(AppError):
    status_code, code = 413, "payload_too_large"


class ServiceUnavailable(AppError):
    status_code, code = 503, "service_unavailable"


class UpstreamError(AppError):
    status_code, code = 502, "upstream_error"


class RateLimited(AppError):
    status_code, code = 429, "rate_limited"
