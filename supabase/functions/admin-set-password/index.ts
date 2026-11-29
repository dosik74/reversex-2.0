const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
  'Content-Type': 'application/json',
};

Deno.serve(async (req) => {
  const respond = (status: number, message: string) =>
    new Response(JSON.stringify({ message }), { status, headers });
  if (req.method === 'OPTIONS') return new Response(null, { headers });
  if (req.method !== 'POST') return respond(405, 'Требуется POST');
  const token = req.headers.get('Authorization');
  if (!token?.startsWith('Bearer ')) return respond(401, 'Войдите в аккаунт');
  try {
    const { username, id, password } = await req.json();
    if (typeof username !== 'string' || typeof id !== 'string' || typeof password !== 'string' ||
        password.length < 12 || new TextEncoder().encode(password).length > 72) {
      return respond(400, 'Нужен пароль от 12 символов и до 72 байт');
    }
    const url = Deno.env.get('SUPABASE_URL')!;
    const authHeaders = {
      apikey: Deno.env.get('SUPABASE_ANON_KEY')!, Authorization: token, 'Content-Type': 'application/json',
    };
    const lookup = await fetch(url + '/rest/v1/rpc/admin_find_account', {
      method: 'POST', headers: authHeaders, body: JSON.stringify({ p_username: username }),
    });
    if (!lookup.ok) return respond(403, 'Доступ запрещён');
    const target = await lookup.json();
    if (!target || target.id !== id || target.protected !== false) return respond(403, 'Аккаунт защищён или изменился');
    const secret = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const updated = await fetch(url + '/auth/v1/admin/users/' + encodeURIComponent(target.id), {
      method: 'PUT',
      headers: { apikey: secret, Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    if (!updated.ok) return respond(400, 'Supabase Auth отклонил смену пароля');
    return respond(200, 'Пароль изменён');
  } catch {
    return respond(400, 'Не удалось обработать запрос');
  }
});
