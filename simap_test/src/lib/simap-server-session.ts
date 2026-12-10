import type { ServerUser } from '@/lib/simap-auth-api'

const TOKEN_KEY = 'simap_server_token'
const USER_KEY = 'simap_server_user'

/** Session đăng nhập thường của Simap (schema server_simap) — không liên quan Keycloak. */
export const saveSimapServerSession = (
	user: ServerUser,
	token: string | null,
): void => {
	if (typeof window === 'undefined') return
	sessionStorage.setItem(USER_KEY, JSON.stringify(user))
	if (token) {
		sessionStorage.setItem(TOKEN_KEY, token)
	} else {
		sessionStorage.removeItem(TOKEN_KEY)
	}
}

export const loadSimapServerSession = (): {
	user: ServerUser | null
	token: string | null
} => {
	if (typeof window === 'undefined') {
		return { user: null, token: null }
	}
	try {
		const rawUser = sessionStorage.getItem(USER_KEY)
		const token = sessionStorage.getItem(TOKEN_KEY)
		if (!rawUser) return { user: null, token: null }
		return {
			user: JSON.parse(rawUser) as ServerUser,
			token,
		}
	} catch {
		return { user: null, token: null }
	}
}

export const clearSimapServerSession = (): void => {
	if (typeof window === 'undefined') return
	sessionStorage.removeItem(USER_KEY)
	sessionStorage.removeItem(TOKEN_KEY)
}
