// Supabase injects the new API keys as a JSON object keyed by key name. The legacy
// SUPABASE_SERVICE_ROLE_KEY stops working once legacy keys are disabled (early 2027).
export function getSecretKey(): string {
  const raw = Deno.env.get('SUPABASE_SECRET_KEYS')
  if (!raw) throw new Error('SUPABASE_SECRET_KEYS is not set')
  const key = JSON.parse(raw)['default']
  if (!key) throw new Error('SUPABASE_SECRET_KEYS has no "default" key')
  return key
}

// For functions deployed with verify_jwt = false that only trusted callers (cron, manual
// runs) may invoke. The new keys are not JWTs, so the gateway can't check them; and
// verify_jwt used to accept the public anon key anyway, so it never really protected
// these functions. Constant-time compare so the key can't be guessed byte by byte.
export function hasSecretKey(req: Request): boolean {
  const given = new TextEncoder().encode(req.headers.get('apikey') ?? '')
  const expected = new TextEncoder().encode(getSecretKey())
  if (given.length !== expected.length) return false
  let diff = 0
  for (let i = 0; i < given.length; i++) diff |= given[i] ^ expected[i]
  return diff === 0
}
