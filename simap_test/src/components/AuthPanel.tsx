'use client'

import Link from 'next/link'
import { useAuth } from '@dassoauth/auth/react'
import { useEffect, useState } from 'react'
import { appConfig } from '@/app.config'
import { loginSimapAccount, type ServerUser } from '@/lib/simap-auth-api'
import {
	clearSimapServerSession,
	loadSimapServerSession,
	saveSimapServerSession,
} from '@/lib/simap-server-session'

export default function AuthPanel() {
	const auth = useAuth()
	const kcUser = auth.user

	const [serverUser, setServerUser] = useState<ServerUser | null>(null)
	const [serverToken, setServerToken] = useState<string | null>(null)
	const [sessionReady, setSessionReady] = useState(false)

	const [loginForm, setLoginForm] = useState({ email: '', password: '' })
	const [loginLoading, setLoginLoading] = useState(false)
	const [loginError, setLoginError] = useState<string | null>(null)

	const [testMeOutput, setTestMeOutput] = useState<string | null>(null)
	const [testMeLoading, setTestMeLoading] = useState(false)

	const [kcCreateLoading, setKcCreateLoading] = useState(false)
	const [kcCreateMessage, setKcCreateMessage] = useState<{
		type: 'success' | 'error'
		text: string
	} | null>(null)

	useEffect(() => {
		const session = loadSimapServerSession()
		setServerUser(session.user)
		setServerToken(session.token)
		setSessionReady(true)
	}, [])

	const handleLogin = async (event: React.FormEvent) => {
		event.preventDefault()
		setLoginLoading(true)
		setLoginError(null)
		try {
			const body = await loginSimapAccount(loginForm)
			if (!body.data?.user) {
				throw new Error('Đăng nhập thành công nhưng thiếu dữ liệu user')
			}
			const token = body.data.tokens?.accessToken || null
			setServerUser(body.data.user)
			setServerToken(token)
			saveSimapServerSession(body.data.user, token)
		} catch (err: unknown) {
			setLoginError(
				err instanceof Error
					? err.message
					: 'Lỗi kết nối Backend Simap',
			)
		} finally {
			setLoginLoading(false)
		}
	}

	const handleTestProfile = async () => {
		if (!serverToken) return
		setTestMeLoading(true)
		setTestMeOutput(null)
		try {
			const res = await fetch(`${appConfig.serverUrl}/api/v1/auth/me`, {
				headers: { Authorization: `Bearer ${serverToken}` },
			})
			const body = await res.json()
			setTestMeOutput(JSON.stringify(body, null, 2))
		} catch (err: unknown) {
			setTestMeOutput(
				`Error: ${err instanceof Error ? err.message : 'Lỗi gọi API'}`,
			)
		} finally {
			setTestMeLoading(false)
		}
	}

	const handleCreateKeycloakUser = async () => {
		if (!serverToken) return
		setKcCreateLoading(true)
		setKcCreateMessage(null)
		try {
			const res = await fetch(
				`${appConfig.serverUrl}/api/v1/auth/keycloak-account`,
				{
					method: 'POST',
					headers: { Authorization: `Bearer ${serverToken}` },
				},
			)
			const body = await res.json()
			if (!res.ok || !body.success) {
				throw new Error(
					body.error?.message || 'Không tạo được user trên Keycloak',
				)
			}
			const {
				email,
				created,
				isLinkedSSO,
				passwordEmailSent,
				passwordEmailError,
			} = body.data
			if (isLinkedSSO) {
				setServerUser((u) => {
					if (!u) return u
					const next = { ...u, isLinkedSSO: true }
					saveSimapServerSession(next, serverToken)
					return next
				})
				return
			}
			const prefix = created
				? `Đã tạo user Keycloak cho ${email}`
				: `User Keycloak ${email} đã tồn tại`
			setKcCreateMessage(
				passwordEmailSent
					? {
							type: 'success',
							text: `✓ ${prefix}. Đã gửi mail đặt mật khẩu.`,
						}
					: {
							type: 'error',
							text: `${prefix}, chưa gửi được mail: ${passwordEmailError}`,
						},
			)
		} catch (err: unknown) {
			setKcCreateMessage({
				type: 'error',
				text:
					err instanceof Error
						? err.message
						: 'Lỗi kết nối Backend Simap',
			})
		} finally {
			setKcCreateLoading(false)
		}
	}

	const handleServerLogout = async () => {
		if (serverToken) {
			try {
				await fetch(`${appConfig.serverUrl}/api/v1/auth/logout`, {
					method: 'POST',
					headers: {
						'Content-Type': 'application/json',
						Authorization: `Bearer ${serverToken}`,
					},
				})
			} catch {
				// ignore network error on logout
			}
		}
		clearSimapServerSession()
		setServerUser(null)
		setServerToken(null)
		setTestMeOutput(null)
		setKcCreateMessage(null)
	}

	const handleKeycloakLogin = () => {
		void auth.login()
	}

	const handleKeycloakLogout = () => {
		void auth.logout()
	}

	if (!sessionReady || auth.status === 'loading') {
		return (
			<div className="w-full max-w-lg rounded-2xl border border-zinc-200 bg-white p-8 text-center shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
				<div className="mx-auto h-6 w-6 animate-spin rounded-full border-2 border-sky-600 border-t-transparent" />
				<p className="mt-3 text-xs text-zinc-500">Đang tải phiên…</p>
			</div>
		)
	}

	if (kcUser) {
		return (
			<div className="w-full max-w-lg space-y-6 rounded-2xl border border-zinc-200 bg-white p-8 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
				<div className="flex items-center justify-between border-b border-zinc-100 pb-4 dark:border-zinc-800">
					<span
						className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ${appConfig.accent.badge}`}
					>
						{appConfig.name} · Keycloak SSO
					</span>
					<span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400">
						<span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
						Data chung (SSO)
					</span>
				</div>
				<div>
					<h2 className="text-xl font-bold text-zinc-900 dark:text-zinc-100">
						Xin chào, {kcUser.displayName || kcUser.username}!
					</h2>
					<p className="mt-1 font-mono text-xs text-zinc-500">
						{kcUser.email}
					</p>
				</div>
				<div className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50/60 p-4 font-mono text-xs dark:border-zinc-800 dark:bg-zinc-950/40">
					<div className="flex justify-between gap-3">
						<span className="text-zinc-500">Session ID</span>
						<span className="truncate text-zinc-800 dark:text-zinc-200">
							{kcUser.sid || 'N/A'}
						</span>
					</div>
					<div className="flex justify-between gap-3">
						<span className="text-zinc-500">Client</span>
						<span>{appConfig.keycloak.clientId}</span>
					</div>
				</div>
				<div className="flex gap-3">
					<a
						href={appConfig.otherAppUrl}
						target="_blank"
						rel="noreferrer"
						className="flex-1 rounded-lg border border-zinc-300 px-4 py-2.5 text-center text-xs font-semibold text-zinc-700 transition-colors hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300"
					>
						Mở {appConfig.otherAppName} (SSO) ↗
					</a>
					<button
						type="button"
						onClick={handleKeycloakLogout}
						className="flex-1 rounded-lg bg-red-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-red-700"
					>
						Đăng xuất SSO
					</button>
				</div>
			</div>
		)
	}

	if (serverUser) {
		return (
			<div className="w-full max-w-lg space-y-6 rounded-2xl border border-zinc-200 bg-white p-8 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
				<div className="flex items-center justify-between border-b border-zinc-100 pb-4 dark:border-zinc-800">
					<span
						className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ${appConfig.accent.badge}`}
					>
						{appConfig.name} · Tài khoản riêng
					</span>
					<span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400">
						<span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
						DB server_simap
					</span>
				</div>
				<div>
					<h2 className="text-xl font-bold text-zinc-900 dark:text-zinc-100">
						Xin chào,{' '}
						{serverUser.displayName ||
							serverUser.username ||
							serverUser.email}
						!
					</h2>
					<p className="mt-1 font-mono text-xs text-zinc-500">
						{serverUser.email}
					</p>
				</div>
				<div className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50/60 p-4 font-mono text-xs dark:border-zinc-800 dark:bg-zinc-950/40">
					<div className="flex justify-between gap-3">
						<span className="text-zinc-500">ID</span>
						<span className="truncate">{serverUser.id}</span>
					</div>
					<div className="flex justify-between gap-3">
						<span className="text-zinc-500">API</span>
						<span className="truncate">{appConfig.serverUrl}</span>
					</div>
				</div>
				{serverToken && (
					<div className="rounded-xl border border-zinc-200 bg-zinc-50/60 p-4 dark:border-zinc-800 dark:bg-zinc-950/40">
						<div className="mb-2 flex items-center justify-between">
							<span className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
								JWT Access Token
							</span>
							<button
								type="button"
								onClick={() =>
									void navigator.clipboard.writeText(serverToken)
								}
								className={`text-xs font-medium ${appConfig.accent.text} hover:underline`}
							>
								Sao chép
							</button>
						</div>
						<p className="line-clamp-2 break-all font-mono text-xs text-zinc-500">
							{serverToken}
						</p>
					</div>
				)}
				<button
					type="button"
					onClick={() => void handleTestProfile()}
					disabled={testMeLoading}
					className="w-full rounded-lg border border-zinc-300 bg-white px-4 py-2.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
				>
					{testMeLoading
						? 'Đang gọi…'
						: 'Test API: GET /api/v1/auth/me'}
				</button>
				{testMeOutput && (
					<pre className="max-h-48 overflow-auto rounded-lg bg-zinc-900 p-3 font-mono text-[11px] text-emerald-400">
						{testMeOutput}
					</pre>
				)}
				{serverUser.isLinkedSSO ? (
					<p className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 p-2 text-center text-xs font-medium text-emerald-600 dark:text-emerald-400">
						✓ Đã liên kết Keycloak SSO (tuỳ chọn)
					</p>
				) : (
					<div className="space-y-2 border-t border-zinc-100 pt-2 dark:border-zinc-800">
						<button
							type="button"
							onClick={() => void handleCreateKeycloakUser()}
							disabled={kcCreateLoading || !serverToken}
							className="flex w-full items-center justify-center gap-2 rounded-xl border border-sky-500/30 bg-sky-500/10 px-4 py-3 text-xs font-semibold text-sky-700 transition-all hover:bg-sky-500/20 disabled:opacity-50 dark:text-sky-300"
						>
							{kcCreateLoading
								? 'Đang liên kết Keycloak…'
								: 'Tích hợp SSO Keycloak (tuỳ chọn)'}
						</button>
						{kcCreateMessage && (
							<div
								className={`rounded-lg border p-2 text-center text-xs font-medium ${
									kcCreateMessage.type === 'success'
										? 'border-emerald-500/20 bg-emerald-500/10 text-emerald-600'
										: 'border-red-500/20 bg-red-500/10 text-red-600'
								}`}
							>
								{kcCreateMessage.text}
							</div>
						)}
					</div>
				)}
				<button
					type="button"
					onClick={() => void handleServerLogout()}
					className="w-full rounded-lg bg-red-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-red-700"
				>
					Đăng xuất tài khoản Simap
				</button>
			</div>
		)
	}

	return (
		<div className="w-full max-w-lg rounded-2xl border border-zinc-200 bg-white p-8 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
			<div className="flex items-center justify-between border-b border-zinc-100 pb-4 dark:border-zinc-800">
				<span
					className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ${appConfig.accent.badge}`}
				>
					{appConfig.name}
				</span>
				<span className="font-mono text-xs text-zinc-400">
					API: {appConfig.serverUrl}
				</span>
			</div>

			<form onSubmit={(e) => void handleLogin(e)} className="mt-6 space-y-4">
				<div>
					<h1 className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
						Đăng nhập tài khoản Simap
					</h1>
					<p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
						Email/mật khẩu lưu trên schema{' '}
						<code className="font-mono">server_simap</code> — không
						dùng data Keycloak hay App A/B.
					</p>
				</div>

				{loginError && (
					<div className="rounded-lg bg-red-50 p-3 text-xs text-red-700 dark:bg-red-500/10 dark:text-red-300">
						{loginError}
					</div>
				)}

				<div>
					<label
						htmlFor="simap-login-email"
						className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400"
					>
						Email
					</label>
					<input
						id="simap-login-email"
						type="email"
						required
						autoComplete="email"
						value={loginForm.email}
						onChange={(e) =>
							setLoginForm({ ...loginForm, email: e.target.value })
						}
						placeholder="ban@example.com"
						aria-label="Email đăng nhập Simap"
						className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500 dark:border-zinc-700 dark:bg-zinc-800"
					/>
				</div>

				<div>
					<label
						htmlFor="simap-login-password"
						className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400"
					>
						Mật khẩu
					</label>
					<input
						id="simap-login-password"
						type="password"
						required
						autoComplete="current-password"
						value={loginForm.password}
						onChange={(e) =>
							setLoginForm({
								...loginForm,
								password: e.target.value,
							})
						}
						placeholder="••••••••"
						aria-label="Mật khẩu đăng nhập Simap"
						className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500 dark:border-zinc-700 dark:bg-zinc-800"
					/>
				</div>

				<button
					type="submit"
					disabled={loginLoading}
					className={`w-full rounded-lg px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors ${appConfig.accent.button} disabled:opacity-50`}
				>
					{loginLoading ? 'Đang xử lý…' : 'Đăng nhập Simap'}
				</button>

				<p className="text-center text-xs text-zinc-500">
					Chưa có tài khoản Simap?{' '}
					<Link
						href="/register"
						className={`font-semibold ${appConfig.accent.text} hover:underline`}
					>
						Đăng ký riêng tại đây
					</Link>
				</p>
			</form>

			<div className="relative my-6">
				<div className="absolute inset-0 flex items-center">
					<div className="w-full border-t border-zinc-200 dark:border-zinc-800" />
				</div>
				<div className="relative flex justify-center text-xs uppercase">
					<span className="bg-white px-3 font-medium text-zinc-400 dark:bg-zinc-900 dark:text-zinc-500">
						Hoặc SSO (data chung)
					</span>
				</div>
			</div>

			<button
				type="button"
				onClick={handleKeycloakLogin}
				disabled={auth.status !== 'anonymous'}
				className="flex w-full items-center justify-center gap-2.5 rounded-xl border border-zinc-300 bg-white px-4 py-3 text-sm font-semibold text-zinc-800 shadow-sm transition-all hover:border-zinc-400 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-800/90 dark:text-zinc-100"
			>
				Đăng nhập bằng DaSSO (Keycloak SSO)
			</button>
			{auth.error && (
				<p className="mt-2 text-center font-mono text-[11px] text-amber-600 dark:text-amber-400">
					Keycloak chưa sẵn sàng: {auth.error.message}
				</p>
			)}
		</div>
	)
}
