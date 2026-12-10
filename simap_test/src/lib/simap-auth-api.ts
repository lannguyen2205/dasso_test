import { appConfig } from '@/app.config'

export interface ServerUser {
	id: string
	email: string
	displayName?: string
	username?: string
	isEmailVerified: boolean
	isLinkedSSO?: boolean
	roles?: string[]
}

interface ApiEnvelope<T> {
	success: boolean
	code?: string
	data?: T
	error?: { message?: string }
}

const requestSimapApi = async <T>(
	path: string,
	init?: RequestInit,
): Promise<ApiEnvelope<T>> => {
	const res = await fetch(`${appConfig.serverUrl}${path}`, {
		...init,
		headers: {
			'Content-Type': 'application/json',
			...(init?.headers || {}),
		},
	})
	const body = (await res.json()) as ApiEnvelope<T>
	if (!res.ok || !body.success) {
		throw new Error(
			body.error?.message || `Yêu cầu thất bại (${res.status})`,
		)
	}
	return body
}

/** Đăng ký tài khoản Simap — chỉ ghi schema `server_simap` qua `simap_test/server`. */
export const registerSimapAccount = async (input: {
	email: string
	password: string
	displayName?: string
	username?: string
}) => {
	return requestSimapApi<{
		email: string
		otpCode?: string
		message?: string
		user?: ServerUser
	}>('/api/v1/auth/register', {
		method: 'POST',
		body: JSON.stringify({
			email: input.email.trim(),
			password: input.password,
			displayName: input.displayName?.trim() || undefined,
			username: input.username?.trim() || undefined,
		}),
	})
}

export const verifySimapEmail = async (input: {
	email: string
	otp: string
}) => {
	return requestSimapApi<{
		user: ServerUser
		tokens?: { accessToken?: string }
	}>('/api/v1/auth/verify-email', {
		method: 'POST',
		body: JSON.stringify({
			email: input.email.trim(),
			otp: input.otp.trim(),
		}),
	})
}

export const resendSimapOtp = async (email: string) => {
	return requestSimapApi<{ otpCode?: string }>(
		'/api/v1/auth/resend-verification',
		{
			method: 'POST',
			body: JSON.stringify({ email: email.trim() }),
		},
	)
}

export const loginSimapAccount = async (input: {
	email: string
	password: string
}) => {
	return requestSimapApi<{
		user: ServerUser
		tokens?: { accessToken?: string }
	}>('/api/v1/auth/login', {
		method: 'POST',
		body: JSON.stringify({
			email: input.email.trim(),
			password: input.password,
		}),
	})
}
