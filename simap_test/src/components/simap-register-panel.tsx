'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { appConfig } from '@/app.config'
import {
	registerSimapAccount,
	resendSimapOtp,
	verifySimapEmail,
} from '@/lib/simap-auth-api'
import { saveSimapServerSession } from '@/lib/simap-server-session'

export default function SimapRegisterPanel() {
	const router = useRouter()
	const [form, setForm] = useState({
		email: '',
		password: '',
		displayName: '',
		username: '',
	})
	const [loading, setLoading] = useState(false)
	const [error, setError] = useState<string | null>(null)

	const [verificationPending, setVerificationPending] = useState(false)
	const [verifyingEmail, setVerifyingEmail] = useState('')
	const [otpInput, setOtpInput] = useState('')
	const [hintOtp, setHintOtp] = useState<string | null>(null)
	const [verifyLoading, setVerifyLoading] = useState(false)
	const [verifyMessage, setVerifyMessage] = useState<{
		type: 'success' | 'error'
		text: string
	} | null>(null)

	const handleChange =
		(field: keyof typeof form) =>
		(event: React.ChangeEvent<HTMLInputElement>) => {
			setForm((prev) => ({ ...prev, [field]: event.target.value }))
		}

	const handleRegister = async (event: React.FormEvent) => {
		event.preventDefault()
		setLoading(true)
		setError(null)
		try {
			const body = await registerSimapAccount(form)
			setVerifyingEmail(form.email.trim())
			setHintOtp(body.data?.otpCode || null)
			setVerificationPending(true)
			setVerifyMessage({
				type: 'success',
				text: 'Đã tạo tài khoản trên DB Simap. Nhập OTP 6 số để kích hoạt (không ghi vào Keycloak).',
			})
		} catch (err: unknown) {
			setError(
				err instanceof Error
					? err.message
					: 'Không đăng ký được tài khoản Simap',
			)
		} finally {
			setLoading(false)
		}
	}

	const handleVerifyEmail = async (event: React.FormEvent) => {
		event.preventDefault()
		setVerifyLoading(true)
		setVerifyMessage(null)
		try {
			const body = await verifySimapEmail({
				email: verifyingEmail,
				otp: otpInput,
			})
			if (!body.data?.user) {
				throw new Error('Xác thực thành công nhưng thiếu dữ liệu user')
			}
			saveSimapServerSession(
				body.data.user,
				body.data.tokens?.accessToken || null,
			)
			router.push('/')
			router.refresh()
		} catch (err: unknown) {
			setVerifyMessage({
				type: 'error',
				text:
					err instanceof Error
						? err.message
						: 'Mã OTP không hợp lệ hoặc đã hết hạn',
			})
		} finally {
			setVerifyLoading(false)
		}
	}

	const handleResendOtp = async () => {
		setVerifyLoading(true)
		setVerifyMessage(null)
		try {
			const body = await resendSimapOtp(verifyingEmail)
			setHintOtp(body.data?.otpCode || null)
			setVerifyMessage({
				type: 'success',
				text: 'Đã gửi lại OTP vào email (vẫn chỉ lưu trên schema server_simap).',
			})
		} catch (err: unknown) {
			setVerifyMessage({
				type: 'error',
				text:
					err instanceof Error
						? err.message
						: 'Không gửi lại được OTP',
			})
		} finally {
			setVerifyLoading(false)
		}
	}

	const handleBackToForm = () => {
		setVerificationPending(false)
		setOtpInput('')
		setVerifyMessage(null)
	}

	return (
		<section
			aria-label="Đăng ký tài khoản Simap"
			className="w-full max-w-lg rounded-2xl border border-zinc-200 bg-white p-8 shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
		>
			<div className="flex items-center justify-between border-b border-zinc-100 pb-4 dark:border-zinc-800">
				<span
					className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ${appConfig.accent.badge}`}
				>
					Đăng ký · {appConfig.name}
				</span>
				<span className="font-mono text-xs text-zinc-400">
					DB: server_simap
				</span>
			</div>

			<div className="mt-4 rounded-xl border border-sky-200 bg-sky-50/80 p-3 text-xs text-sky-900 dark:border-sky-900/50 dark:bg-sky-950/30 dark:text-sky-200">
				<p className="font-semibold">Tài khoản riêng của Simap</p>
				<p className="mt-1 text-[11px] leading-relaxed opacity-90">
					Đăng ký này chỉ lưu user/OTP trên{' '}
					<code className="font-mono">simap_test/server</code> (schema{' '}
					<code className="font-mono">server_simap</code>). Không tạo
					user Keycloak và không dùng DB của App A/B. SSO Keycloak là
					luồng riêng trên trang đăng nhập.
				</p>
				<p className="mt-1 font-mono text-[10px] text-sky-700/80 dark:text-sky-300/80">
					API: {appConfig.serverUrl}/api/v1/auth/register
				</p>
			</div>

			{verificationPending ? (
				<div className="mt-6 space-y-4">
					<div className="rounded-xl border border-indigo-100 bg-indigo-50/70 p-4 dark:border-indigo-900/50 dark:bg-indigo-950/20">
						<h1 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
							Xác thực email Simap
						</h1>
						<p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
							OTP đã gửi tới{' '}
							<strong className="font-mono text-sky-700 dark:text-sky-300">
								{verifyingEmail}
							</strong>
						</p>
						{hintOtp && (
							<div className="mt-3 inline-flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300">
								<span>OTP test:</span>
								<strong className="font-mono text-sm tracking-wider">
									{hintOtp}
								</strong>
							</div>
						)}
					</div>

					{verifyMessage && (
						<div
							className={`rounded-lg p-3 text-xs ${
								verifyMessage.type === 'success'
									? 'bg-green-50 text-green-700 dark:bg-green-500/10 dark:text-green-300'
									: 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300'
							}`}
						>
							{verifyMessage.text}
						</div>
					)}

					<form onSubmit={(e) => void handleVerifyEmail(e)} className="space-y-4">
						<div>
							<label
								htmlFor="simap-otp"
								className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400"
							>
								Mã OTP 6 số
							</label>
							<input
								id="simap-otp"
								type="text"
								required
								maxLength={6}
								inputMode="numeric"
								autoComplete="one-time-code"
								value={otpInput}
								onChange={(e) =>
									setOtpInput(e.target.value.replace(/\D/g, ''))
								}
								placeholder="123456"
								aria-label="Nhập mã OTP 6 số"
								className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-center font-mono text-lg tracking-widest focus:outline-none focus:ring-2 focus:ring-sky-500 dark:border-zinc-700 dark:bg-zinc-800"
							/>
						</div>
						<button
							type="submit"
							disabled={verifyLoading || otpInput.length !== 6}
							className={`w-full rounded-lg px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors ${appConfig.accent.button} disabled:opacity-50`}
						>
							{verifyLoading
								? 'Đang kích hoạt…'
								: 'Kích hoạt tài khoản Simap'}
						</button>
					</form>

					<div className="flex items-center justify-between pt-1 text-xs">
						<button
							type="button"
							tabIndex={0}
							aria-label="Gửi lại mã OTP"
							onClick={() => void handleResendOtp()}
							disabled={verifyLoading}
							className={`${appConfig.accent.text} font-medium hover:underline disabled:opacity-50`}
						>
							Gửi lại OTP
						</button>
						<button
							type="button"
							tabIndex={0}
							aria-label="Quay lại form đăng ký"
							onClick={handleBackToForm}
							className="text-zinc-500 hover:text-zinc-700 dark:text-zinc-400"
						>
							Quay lại form
						</button>
					</div>
				</div>
			) : (
				<form
					onSubmit={(e) => void handleRegister(e)}
					className="mt-6 space-y-4"
				>
					<div>
						<h1 className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
							Tạo tài khoản Simap
						</h1>
						<p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
							Email + mật khẩu lưu riêng cho ứng dụng Simap. Sau khi
							đăng ký sẽ xác thực OTP email.
						</p>
					</div>

					{error && (
						<div className="rounded-lg bg-red-50 p-3 text-xs text-red-700 dark:bg-red-500/10 dark:text-red-300">
							{error}
						</div>
					)}

					<div>
						<label
							htmlFor="simap-display-name"
							className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400"
						>
							Tên hiển thị
						</label>
						<input
							id="simap-display-name"
							type="text"
							value={form.displayName}
							onChange={handleChange('displayName')}
							placeholder="Nguyễn Văn A"
							aria-label="Tên hiển thị"
							className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500 dark:border-zinc-700 dark:bg-zinc-800"
						/>
					</div>

					<div>
						<label
							htmlFor="simap-username"
							className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400"
						>
							Username (tuỳ chọn)
						</label>
						<input
							id="simap-username"
							type="text"
							value={form.username}
							onChange={handleChange('username')}
							placeholder="simap_user"
							aria-label="Username tuỳ chọn"
							className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500 dark:border-zinc-700 dark:bg-zinc-800"
						/>
					</div>

					<div>
						<label
							htmlFor="simap-email"
							className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400"
						>
							Email
						</label>
						<input
							id="simap-email"
							type="email"
							required
							autoComplete="email"
							value={form.email}
							onChange={handleChange('email')}
							placeholder="ban@example.com"
							aria-label="Email đăng ký Simap"
							className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500 dark:border-zinc-700 dark:bg-zinc-800"
						/>
					</div>

					<div>
						<label
							htmlFor="simap-password"
							className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400"
						>
							Mật khẩu (tối thiểu 6 ký tự)
						</label>
						<input
							id="simap-password"
							type="password"
							required
							minLength={6}
							autoComplete="new-password"
							value={form.password}
							onChange={handleChange('password')}
							placeholder="••••••••"
							aria-label="Mật khẩu đăng ký Simap"
							className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500 dark:border-zinc-700 dark:bg-zinc-800"
						/>
					</div>

					<button
						type="submit"
						disabled={loading}
						className={`w-full rounded-lg px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors ${appConfig.accent.button} disabled:opacity-50`}
					>
						{loading ? 'Đang tạo tài khoản…' : 'Đăng ký tài khoản Simap'}
					</button>

					<p className="text-center text-xs text-zinc-500">
						Đã có tài khoản?{' '}
						<Link
							href="/"
							className={`font-semibold ${appConfig.accent.text} hover:underline`}
						>
							Đăng nhập
						</Link>
					</p>
				</form>
			)}
		</section>
	)
}
