import { AuthProvider } from '@dassoauth/auth/react'
import type { Metadata } from 'next'
import { Geist, Geist_Mono } from 'next/font/google'
import { appConfig } from '@/app.config'
import './globals.css'

const geistSans = Geist({
	variable: '--font-geist-sans',
	subsets: ['latin', 'vietnamese'],
})

const geistMono = Geist_Mono({
	variable: '--font-geist-mono',
	subsets: ['latin'],
})

export const metadata: Metadata = {
	title: `${appConfig.name} · DaSSO`,
	description: 'Mẫu tích hợp @dassoauth/auth cho Next.js 16 App Router',
}

export default function RootLayout({
	children,
}: Readonly<{
	children: React.ReactNode
}>) {
	return (
		<html
			lang="vi"
			className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
		>
			<body className="min-h-full flex flex-col">
				{/*
				  AuthProvider phải bọc cây React phía client.
				  Session Keycloak chỉ có trên browser — Server Component
				  và middleware Next.js không đọc được phiên này.
				*/}
				<AuthProvider config={appConfig.keycloak}>
					{children}
				</AuthProvider>
			</body>
		</html>
	)
}
