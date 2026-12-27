package com.dasso.risktracker.user;

import jakarta.persistence.Column;
import jakarta.persistence.Convert;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.UUID;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.UpdateTimestamp;

/** An account of this app. It can log in with its own password, through Keycloak, or both. */
@Entity
@Table(name = "users")
public class User {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    /** Always lower-case. */
    @Column(nullable = false)
    private String email;

    private String displayName;

    /** Null when the account was created by a Keycloak login and has no local password. */
    private String passwordHash;

    @Column(nullable = false)
    private boolean emailVerified;

    @Convert(converter = RolesConverter.class)
    @Column(nullable = false)
    private Set<String> roles = new LinkedHashSet<>(Set.of("user"));

    /** The "sub" claim of the Keycloak user this account belongs to. */
    private String keycloakUserId;

    /** True once the owner is known to be able to log in through Keycloak. */
    @Column(nullable = false)
    private boolean linkedSso;

    @CreationTimestamp
    @Column(nullable = false, updatable = false)
    private Instant createdAt;

    @UpdateTimestamp
    @Column(nullable = false)
    private Instant updatedAt;

    protected User() {}

    public User(String email, String displayName) {
        this.email = email;
        this.displayName = displayName;
    }

    public UUID getId() {
        return id;
    }

    public String getEmail() {
        return email;
    }

    public String getDisplayName() {
        return displayName;
    }

    public void setDisplayName(String displayName) {
        this.displayName = displayName;
    }

    public String getPasswordHash() {
        return passwordHash;
    }

    public void setPasswordHash(String passwordHash) {
        this.passwordHash = passwordHash;
    }

    public boolean isEmailVerified() {
        return emailVerified;
    }

    public void setEmailVerified(boolean emailVerified) {
        this.emailVerified = emailVerified;
    }

    public Set<String> getRoles() {
        return roles;
    }

    public void setRoles(Set<String> roles) {
        this.roles = new LinkedHashSet<>(roles);
    }

    public String getKeycloakUserId() {
        return keycloakUserId;
    }

    public void setKeycloakUserId(String keycloakUserId) {
        this.keycloakUserId = keycloakUserId;
    }

    public boolean isLinkedSso() {
        return linkedSso;
    }

    public void setLinkedSso(boolean linkedSso) {
        this.linkedSso = linkedSso;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }
}
