package com.dasso.risktracker.common;

/**
 * Response envelope shared with the other DaSSO mock backends (server-a / server-b):
 * {@code {"success": true, "code": "...", "data": ...}} or
 * {@code {"success": false, "error": {"code": "...", "message": "...", "details": ...}}}.
 */
public final class ApiResponse {

    private ApiResponse() {}

    public record Success<T>(boolean success, String code, T data) {}

    public record Failure(boolean success, Error error) {}

    public record Error(String code, String message, Object details) {}

    public static <T> Success<T> ok(String code, T data) {
        return new Success<>(true, code, data);
    }

    public static Failure error(String code, String message, Object details) {
        return new Failure(false, new Error(code, message, details));
    }
}
