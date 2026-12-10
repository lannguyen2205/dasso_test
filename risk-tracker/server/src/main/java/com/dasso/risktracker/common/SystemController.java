package com.dasso.risktracker.common;

import java.time.Instant;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class SystemController {

    @GetMapping("/health")
    ApiResponse.Success<Map<String, Object>> health() {
        return ApiResponse.ok(
                ResponseCodes.SUCCESS,
                Map.of("status", "ok", "service", "risk-tracker-server", "timestamp", Instant.now()));
    }
}
