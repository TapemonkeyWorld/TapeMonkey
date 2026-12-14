/** Only replace a saved guest when the service explicitly rejects that session
 * and the player consents. A failed read must never silently start a new save. */
export async function restoreSession<T>(
  token: string,
  official: boolean,
  load: (token: string) => Promise<T>,
  replace: () => boolean,
) {
  if (!token) return
  try {
    return await load(token)
  } catch (e) {
    if (official || !(e instanceof Error && 'expired' in e && e.expired === true) || !replace()) throw e
  }
}
