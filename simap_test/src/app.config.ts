// Dual auth: Server OTP → simap_test/server (schema server_simap riêng).
// Keycloak SSO → realm dasso / client simap-test (data dùng chung).
export const appConfig = {
	name: 'Simap Test',
	otherAppName: 'App A',
	accent: {
		button:
			'bg-sky-600 hover:bg-sky-500 focus-visible:outline-sky-600',
		badge:
			'bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300',
		ring: 'ring-sky-600/20',
		border: 'border-sky-500',
		text: 'text-sky-600 dark:text-sky-400',
	},
	keycloak: {
		url: process.env.NEXT_PUBLIC_KEYCLOAK_URL ?? 'http://localhost:8080',
		realm: process.env.NEXT_PUBLIC_KEYCLOAK_REALM ?? 'dasso',
		clientId:
			process.env.NEXT_PUBLIC_KEYCLOAK_CLIENT_ID ?? 'simap-test',
	},
	serverUrl:
		process.env.NEXT_PUBLIC_SERVER_SIMAP_URL ??
		process.env.NEXT_PUBLIC_SERVER_URL ??
		'http://localhost:4003',
	otherAppUrl:
		process.env.NEXT_PUBLIC_OTHER_APP_URL ?? 'http://localhost:3001',
}
