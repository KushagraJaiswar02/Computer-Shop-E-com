type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

export class ApiError extends Error {
  constructor(readonly status: number, message: string, readonly data?: unknown) { super(message); }
}

export class NetworkError extends Error {
  constructor() { super('Could not reach the shop. Check your connection and try again.'); }
}

let csrf: string | undefined;
let generation = 0;
let pending: Promise<string> | undefined;
export function resetCsrf(token?: string) {
  generation++;
  csrf = token;
  pending = undefined;
}

async function send<T>(path: `/api/${string}`, method: Method, body?: unknown, headers: Record<string,string> = {}, signal?:AbortSignal): Promise<T> {
  let response: Response;
  let text: string;
  try {
    response = await fetch(path, { method, signal, credentials: 'same-origin', cache: 'no-store', redirect: 'error',
      headers: { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body) });
    text = await response.text();
  } catch { throw new NetworkError(); }
  let data;
  if (text && response.headers.get('Content-Type')?.includes('application/json')) {
    try { data = JSON.parse(text); } catch { throw new ApiError(response.status, 'Invalid response from the shop.'); }
  }
  if (!response.ok) throw new ApiError(response.status, typeof data?.error === 'string' ? data.error : 'The shop could not complete this request.', data);
  if (text && data === undefined) throw new ApiError(response.status, 'Invalid response from the shop.');
  return data as T;
}

function token() {
  if (csrf) return Promise.resolve(csrf);
  if (!pending) {
    const start = generation;
    pending = send<{ csrfToken: string }>('/api/auth/csrf', 'POST', undefined, { 'X-CSRF-Bootstrap': '1' })
      .then(data => {
        if (generation !== start) throw new Error('Your session changed. Please try again.');
        if (!/^[a-f0-9]{64}$/.test(data.csrfToken)) throw new Error('Invalid session response.');
        return csrf = data.csrfToken;
      }).finally(() => { if (generation === start) pending = undefined; });
  }
  return pending;
}

export async function uploadMedia<T>(
  path: `/api/${string}`,
  file: File,
  alt = '',
  onProgress?: (percent: number) => void
): Promise<T> {
  const start = generation;
  const csrfToken = await token();
  const formData = new FormData();
  formData.append('file', file);
  if (alt.trim()) formData.append('alt', alt.trim());

  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', path, true);
    xhr.withCredentials = true;
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.setRequestHeader('X-CSRF-Token', csrfToken);

    xhr.upload.onprogress = event => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };

    xhr.onerror = () => reject(new NetworkError());
    xhr.onload = () => {
      let data: unknown;
      try {
        data = xhr.responseText ? JSON.parse(xhr.responseText) : undefined;
      } catch {
        reject(new ApiError(xhr.status, 'Invalid response from the shop.'));
        return;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(data as T);
        return;
      }
      const message =
        data && typeof data === 'object' && 'error' in data && typeof (data as { error?: unknown }).error === 'string'
          ? (data as { error: string }).error
          : 'Upload failed.';
      if (generation === start && (xhr.status === 401 || (xhr.status === 403 && message === 'Invalid CSRF token'))) {
        resetCsrf();
        window.dispatchEvent(new CustomEvent('account-session-recheck', { detail: xhr.status === 403 ? 'csrf' : 'expired' }));
      }
      reject(new ApiError(xhr.status, message));
    };
    xhr.send(formData);
  });
}

export async function api<T>(path: `/api/${string}`, method: Method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  const start = generation;
  try {
    return await send<T>(path, method, body, method === 'GET' ? {} : { 'X-CSRF-Token': await token() }, signal);
  } catch (error) {
    if (generation === start && error instanceof ApiError) {
      const expired = error.status === 401 && path !== '/api/auth/login' && path !== '/api/auth/me';
      const invalidToken = error.status === 403 && error.message === 'Invalid CSRF token';
      if (expired || invalidToken) {
        resetCsrf();
        window.dispatchEvent(new CustomEvent('account-session-recheck', { detail: invalidToken ? 'csrf' : 'expired' }));
      }
    }
    throw error;
  }
}
