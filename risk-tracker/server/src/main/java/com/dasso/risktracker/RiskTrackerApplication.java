package com.dasso.risktracker;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.ConfigurationPropertiesScan;

@SpringBootApplication
@ConfigurationPropertiesScan
public class RiskTrackerApplication {

    public static void main(String[] args) {
        SpringApplication.run(RiskTrackerApplication.class, args);
    }
}
