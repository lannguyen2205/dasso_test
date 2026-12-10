package com.dasso.risktracker.common;

import org.springframework.http.HttpStatus;

/** A failure the client is told about: HTTP status + a code from {@link ResponseCodes}. */
public class ApiException extends RuntimeException {

    private final HttpStatus status;
    private final String code;

    public ApiException(HttpStatus status, String code, String message) {
        super(message);
        this.status = status;
        this.code = code;
    }

    public HttpStatus getStatus() {
        return status;
    }

    public String getCode() {
        return code;
    }
}
