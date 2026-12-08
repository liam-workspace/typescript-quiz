// Where invitations and roles live: the same sign-in service the admin app
// signs in to.
export function authConsoleUrl(path: string): string {
  const issuer = import.meta.env.VITE_AUTH_ISSUER as string | undefined

  return new URL(path, issuer ?? "https://auth.icovn.me").toString()
}
