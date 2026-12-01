const apiRoot = location.origin === 'https://jofforka.github.io'
  ? 'https://vfdhiovzzuaaqnsaithj.supabase.co/functions/v1/ruono-commerce'
  : '/api';

export async function request(path, { method = 'GET', data, token } = {}) {
  const headers = { Accept: 'application/json' };
  if (data !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${apiRoot}/${path}`, { method, headers, cache: 'no-store', body: data === undefined ? undefined : JSON.stringify(data) });
  if (!response.headers.get('Content-Type')?.includes('application/json')) {
    throw new Error('The Ruono Farms ordering service is unavailable.');
  }
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error ?? 'The request failed.'), { status:response.status });
  return result;
}
export const money = kobo => new Intl.NumberFormat('en-NG', { style:'currency', currency:'NGN' }).format(kobo / 100);
export const element = (tag, text) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
};
