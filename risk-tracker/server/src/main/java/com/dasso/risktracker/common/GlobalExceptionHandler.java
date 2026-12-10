package com.dasso.risktracker.common;

import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.InsufficientAuthenticationException;
import org.springframework.security.core.AuthenticationException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.context.request.WebRequest;
import org.springframework.web.servlet.mvc.method.annotation.ResponseEntityExceptionHandler;

/** Turns every failure into the {@link ApiResponse.Failure} envelope. */
@RestControllerAdvice
public class GlobalExceptionHandler extends ResponseEntityExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    @ExceptionHandler(ApiException.class)
    ResponseEntity<Object> handleApiException(ApiException ex) {
        return failure(ex.getStatus(), ex.getCode(), ex.getMessage(), null);
    }

    /** Missing, expired, forged or otherwise rejected bearer token (forwarded by SecurityConfig). */
    @ExceptionHandler(AuthenticationException.class)
    ResponseEntity<Object> handleAuthentication(AuthenticationException ex) {
        boolean noToken = ex instanceof InsufficientAuthenticationException;
        return failure(
                HttpStatus.UNAUTHORIZED,
                noToken ? ResponseCodes.UNAUTHORIZED : ResponseCodes.INVALID_TOKEN,
                noToken ? "Authentication is required: send an Authorization: Bearer <token> header" : ex.getMessage(),
                null);
    }

    @ExceptionHandler(AccessDeniedException.class)
    ResponseEntity<Object> handleAccessDenied(AccessDeniedException ex) {
        return failure(HttpStatus.FORBIDDEN, ResponseCodes.FORBIDDEN, "You are not allowed to do this", null);
    }

    /** Two requests created the same unique row at once (e.g. registering one email twice). */
    @ExceptionHandler(DataIntegrityViolationException.class)
    ResponseEntity<Object> handleConflict(DataIntegrityViolationException ex) {
        return failure(HttpStatus.CONFLICT, ResponseCodes.CONFLICT, "The request conflicts with existing data", null);
    }

    @ExceptionHandler(Exception.class)
    ResponseEntity<Object> handleUnexpected(Exception ex) {
        log.error("Unhandled error", ex);
        return failure(
                HttpStatus.INTERNAL_SERVER_ERROR,
                ResponseCodes.SERVER_ERROR,
                "An unexpected internal server error occurred",
                null);
    }

    @Override
    protected ResponseEntity<Object> handleMethodArgumentNotValid(
            MethodArgumentNotValidException ex, HttpHeaders headers, HttpStatusCode status, WebRequest request) {
        List<String> details = ex.getBindingResult().getFieldErrors().stream()
                .map(error -> error.getField() + ": " + error.getDefaultMessage())
                .sorted()
                .toList();
        return failure(status, ResponseCodes.VALIDATION_ERROR, "Request validation failed", details);
    }

    /** Spring MVC's own errors (malformed JSON, unknown route, wrong HTTP method, ...). */
    @Override
    protected ResponseEntity<Object> handleExceptionInternal(
            Exception ex, Object body, HttpHeaders headers, HttpStatusCode status, WebRequest request) {
        String message = body instanceof ProblemDetail problem ? problem.getDetail() : ex.getMessage();
        return ResponseEntity.status(status)
                .headers(headers)
                .body(ApiResponse.error(codeFor(status), message, null));
    }

    private static ResponseEntity<Object> failure(HttpStatusCode status, String code, String message, Object details) {
        return ResponseEntity.status(status).body(ApiResponse.error(code, message, details));
    }

    private static String codeFor(HttpStatusCode status) {
        if (status.value() == HttpStatus.NOT_FOUND.value()) return ResponseCodes.NOT_FOUND;
        return status.is4xxClientError() ? ResponseCodes.VALIDATION_ERROR : ResponseCodes.SERVER_ERROR;
    }
}
