import type { Metadata } from 'next'
import SimapRegisterPanel from '@/components/simap-register-panel'

export const metadata: Metadata = {
	title: 'Đăng ký Simap · tài khoản riêng',
	description:
		'Đăng ký tài khoản Simap — lưu trên schema server_simap, không dùng data Keycloak chung',
}

export default function RegisterPage() {
	return (
		<main className="flex flex-1 items-center justify-center bg-zinc-50 px-4 py-16 dark:bg-black">
			<SimapRegisterPanel />
		</main>
	)
}
