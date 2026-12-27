package com.dasso.risktracker.auth;

import com.dasso.risktracker.auth.AuthDtos.Tokens;
import com.dasso.risktracker.config.AppProperties;
import com.dasso.risktracker.user.User;
import java.time.Instant;
import java.util.List;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.stereotype.Service;

/** Issues this app's own access tokens, for accounts that log in with email + password. */
@Service
public class LocalTokenService {

    private final JwtEncoder encoder;
    private final AppProperties.Jwt settings;

    public LocalTokenService(JwtEncoder encoder, AppProperties props) {
        this.encoder = encoder;
        this.settings = props.jwt();
    }

    public Tokens issue(User user) {
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder()
                .issuer(settings.issuer())
                .subject(user.getId().toString())
                .issuedAt(now)
                .expiresAt(now.plus(settings.ttl()))
                .claim("email", user.getEmail())
                .claim("roles", List.copyOf(user.getRoles()))
                .build();
        JwsHeader header = JwsHeader.with(MacAlgorithm.HS256).build();
        String token = encoder.encode(JwtEncoderParameters.from(header, claims)).getTokenValue();
        return new Tokens(token, "Bearer", settings.ttl().toSeconds());
    }
}
