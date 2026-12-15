export const LOCAL_COOKIE = 'duckdock_local';
const LOCAL_SIGN_IN = '/api/session/local';

export async function browserCredential(url: string, key: string): Promise<string> {
  const answer = await fetch(`${url}${LOCAL_SIGN_IN}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key }) });
  const given = answer.headers.getSetCookie().map((line) => line.split(';')[0] ?? '').find((pair) => pair.startsWith(`${LOCAL_COOKIE}=`));
  if (!answer.ok || !given) throw new Error(`DuckDock did not sign this window in (${answer.status})`);
  return given.slice(LOCAL_COOKIE.length + 1);
}
