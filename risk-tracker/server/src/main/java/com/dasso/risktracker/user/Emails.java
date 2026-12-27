package com.dasso.risktracker.user;

import java.util.Locale;

public final class Emails {

    private Emails() {}

    /** The form emails are stored and compared in. */
    public static String normalize(String email) {
        return email.trim().toLowerCase(Locale.ROOT);
    }
}
