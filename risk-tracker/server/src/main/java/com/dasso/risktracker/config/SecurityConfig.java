package com.dasso.risktracker.config;

import com.dasso.risktracker.auth.AppAuthentication;
import com.dasso.risktracker.auth.TokenAuthenticationService;
import com.nimbusds.jose.jwk.source.ImmutableSecret;
import jakarta.servlet.http.HttpServletRequest;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.convert.converter.Converter;
import org.springframework.http.HttpMethod;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.AuthenticationManagerResolver;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtClaimValidator;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtValidators;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.security.oauth2.jwt.NimbusJwtEncoder;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationProvider;
import org.springframework.security.oauth2.server.resource.authentication.JwtIssuerAuthenticationManagerResolver;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;
import org.springframework.web.servlet.HandlerExceptionResolver;

@Configuration
public class SecurityConfig {

    private static final int MIN_HS256_KEY_BYTES = 32;

    @Bean
    SecurityFilterChain securityFilterChain(
            HttpSecurity http,
            AuthenticationManagerResolver<HttpServletRequest> tokenAuthenticationManagerResolver,
            @Qualifier("handlerExceptionResolver") HandlerExceptionResolver exceptionResolver)
            throws Exception {
        http.cors(Customizer.withDefaults())
                // Stateless API authenticated by an Authorization header: there is no cookie to forge.
                .csrf(AbstractHttpConfigurer::disable)
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(requests -> requests
                        .requestMatchers("/health", "/error")
                        .permitAll()
                        .requestMatchers(
                                HttpMethod.POST,
                                "/api/v1/auth/register",
                                "/api/v1/auth/verify-email",
                                "/api/v1/auth/resend-verification",
                                "/api/v1/auth/login")
                        .permitAll()
                        .anyRequest()
                        .authenticated())
                .oauth2ResourceServer(bearer -> bearer.authenticationManagerResolver(tokenAuthenticationManagerResolver)
                        // Hand 401/403 to GlobalExceptionHandler so they use the same JSON envelope.
                        .authenticationEntryPoint((request, response, ex) ->
                                exceptionResolver.resolveException(request, response, null, ex))
                        .accessDeniedHandler((request, response, ex) ->
                                exceptionResolver.resolveException(request, response, null, ex)));
        return http.build();
    }

    /**
     * The API accepts bearer tokens from two issuers and picks the validator by the token's
     * "iss" claim:
     * <ul>
     *   <li>this server (local email + password login): HS256, signed with {@code app.jwt.secret};
     *   <li>Keycloak (SSO login in the web app): RS256, verified with the realm's public keys.
     * </ul>
     * A token from any other issuer is rejected.
     */
    @Bean
    AuthenticationManagerResolver<HttpServletRequest> tokenAuthenticationManagerResolver(
            AppProperties props, SecretKey localJwtKey, TokenAuthenticationService tokens) {
        NimbusJwtDecoder localDecoder = NimbusJwtDecoder.withSecretKey(localJwtKey)
                .macAlgorithm(MacAlgorithm.HS256)
                .build();
        localDecoder.setJwtValidator(
                JwtValidators.createDefaultWithIssuer(props.jwt().issuer()));

        AppProperties.Keycloak keycloak = props.keycloak();
        // The keys are downloaded on the first Keycloak token, so the server starts without Keycloak.
        NimbusJwtDecoder keycloakDecoder =
                NimbusJwtDecoder.withJwkSetUri(keycloak.jwkSetUri()).build();
        keycloakDecoder.setJwtValidator(new DelegatingOAuth2TokenValidator<>(
                JwtValidators.createDefaultWithIssuer(keycloak.issuerUri()),
                // Every client of the realm gets tokens signed with the same keys. Without this
                // check a token issued to App A would also be accepted here.
                new JwtClaimValidator<String>("azp", keycloak.clientId()::equals)));

        Map<String, AuthenticationManager> managersByIssuer = Map.of(
                props.jwt().issuer(), authenticationManager(localDecoder, tokens::fromLocalToken),
                keycloak.issuerUri(), authenticationManager(keycloakDecoder, tokens::fromKeycloakToken));
        return new JwtIssuerAuthenticationManagerResolver(managersByIssuer::get);
    }

    private static AuthenticationManager authenticationManager(
            JwtDecoder decoder, Converter<Jwt, AppAuthentication> converter) {
        JwtAuthenticationProvider provider = new JwtAuthenticationProvider(decoder);
        provider.setJwtAuthenticationConverter(converter);
        return provider::authenticate;
    }

    @Bean
    SecretKey localJwtKey(AppProperties props) {
        byte[] secret = props.jwt().secret().getBytes(StandardCharsets.UTF_8);
        if (secret.length < MIN_HS256_KEY_BYTES) {
            throw new IllegalStateException("JWT_SECRET must be at least " + MIN_HS256_KEY_BYTES + " bytes long");
        }
        return new SecretKeySpec(secret, "HmacSHA256");
    }

    @Bean
    JwtEncoder localJwtEncoder(SecretKey localJwtKey) {
        return new NimbusJwtEncoder(new ImmutableSecret<>(localJwtKey));
    }

    @Bean
    PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    @Bean
    CorsConfigurationSource corsConfigurationSource(AppProperties props) {
        CorsConfiguration cors = new CorsConfiguration();
        cors.setAllowedOrigins(List.of(props.clientOrigin()));
        cors.setAllowedMethods(List.of("GET", "POST", "OPTIONS"));
        cors.setAllowedHeaders(List.of("Authorization", "Content-Type"));
        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/**", cors);
        return source;
    }
}
