package com.dasso.risktracker.keycloak;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.AdditionalAnswers.returnsFirstArg;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.dasso.risktracker.user.User;
import com.dasso.risktracker.user.UserRepository;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.oauth2.jwt.Jwt;

@ExtendWith(MockitoExtension.class)
class KeycloakUserLinkerTest {

    private static final String KEYCLOAK_ID = "kc-user-1";
    private static final String EMAIL = "alice@example.com";

    @Mock
    private UserRepository users;

    private KeycloakUserLinker linker;

    @BeforeEach
    void setUp() {
        linker = new KeycloakUserLinker(users);
        lenient().when(users.saveAndFlush(any(User.class))).then(returnsFirstArg());
    }

    @Test
    void createsAnAccountWithoutPasswordOnFirstLogin() {
        when(users.findByKeycloakUserId(KEYCLOAK_ID)).thenReturn(Optional.empty());
        when(users.findByEmail(EMAIL)).thenReturn(Optional.empty());

        User user = linker.resolve(token("Alice@Example.com", true));

        assertThat(user.getEmail()).isEqualTo(EMAIL);
        assertThat(user.getDisplayName()).isEqualTo("Alice Doe");
        assertThat(user.getPasswordHash()).isNull();
        assertThat(user.isEmailVerified()).isTrue();
        assertThat(user.getKeycloakUserId()).isEqualTo(KEYCLOAK_ID);
        assertThat(user.isLinkedSso()).isTrue();
        verify(users).saveAndFlush(user);
    }

    @Test
    void linksAVerifiedLocalAccountWithTheSameEmailAndKeepsItsPassword() {
        User existing = localAccount(true);
        when(users.findByKeycloakUserId(KEYCLOAK_ID)).thenReturn(Optional.empty());
        when(users.findByEmail(EMAIL)).thenReturn(Optional.of(existing));

        User user = linker.resolve(token(EMAIL, true));

        assertThat(user).isSameAs(existing);
        assertThat(user.getPasswordHash()).isEqualTo("local-hash");
        assertThat(user.getKeycloakUserId()).isEqualTo(KEYCLOAK_ID);
        assertThat(user.isLinkedSso()).isTrue();
    }

    @Test
    void takesOverAnUnverifiedRegistrationAndDropsItsPassword() {
        User pending = localAccount(false);
        when(users.findByKeycloakUserId(KEYCLOAK_ID)).thenReturn(Optional.empty());
        when(users.findByEmail(EMAIL)).thenReturn(Optional.of(pending));

        User user = linker.resolve(token(EMAIL, true));

        assertThat(user).isSameAs(pending);
        assertThat(user.getPasswordHash()).isNull();
        assertThat(user.isEmailVerified()).isTrue();
        assertThat(user.getKeycloakUserId()).isEqualTo(KEYCLOAK_ID);
    }

    @Test
    void findsAnAccountAlreadyLinkedByKeycloakIdEvenAfterItsEmailChanged() {
        User linked = localAccount(true);
        linked.setKeycloakUserId(KEYCLOAK_ID);
        when(users.findByKeycloakUserId(KEYCLOAK_ID)).thenReturn(Optional.of(linked));

        User user = linker.resolve(token("new-address@example.com", true));

        assertThat(user).isSameAs(linked);
        assertThat(user.getEmail()).isEqualTo(EMAIL);
        assertThat(user.isLinkedSso()).isTrue();
        verify(users, never()).findByEmail(any());
    }

    @Test
    void rejectsAKeycloakAccountWhoseEmailIsNotVerified() {
        assertThatThrownBy(() -> linker.resolve(token(EMAIL, false)))
                .isInstanceOf(BadCredentialsException.class)
                .hasMessageContaining("not been verified");
        verifyNoInteractions(users);
    }

    @Test
    void rejectsATokenWithoutEmail() {
        Jwt token = Jwt.withTokenValue("token")
                .header("alg", "RS256")
                .subject(KEYCLOAK_ID)
                .claim("email_verified", true)
                .build();

        assertThatThrownBy(() -> linker.resolve(token)).isInstanceOf(BadCredentialsException.class);
        verifyNoInteractions(users);
    }

    private static User localAccount(boolean emailVerified) {
        User user = new User(EMAIL, "Alice");
        user.setPasswordHash("local-hash");
        user.setEmailVerified(emailVerified);
        return user;
    }

    private static Jwt token(String email, boolean emailVerified) {
        return Jwt.withTokenValue("token")
                .header("alg", "RS256")
                .subject(KEYCLOAK_ID)
                .claim("email", email)
                .claim("email_verified", emailVerified)
                .claim("name", "Alice Doe")
                .build();
    }
}
