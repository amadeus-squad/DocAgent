export class ApiError extends Error {
  constructor(message: string, public status = 0, public code = 'API_ERROR') {
    super(message);
    this.name = 'ApiError';
  }
}

async function errorFrom(response: Response): Promise<ApiError> {
  const text = await response.text();
  let data: unknown;
  try { data = JSON.parse(text); } catch { /* Plain-text errors are handled below. */ }
  const object = data && typeof data === 'object' && !Array.isArray(data) ? data as Record<string, unknown> : null;
  const message = typeof object?.error === 'string' ? object.error
    : response.status === 429 ? 'Trop de requêtes. Patientez avant de réessayer / Too many requests. Please wait.'
    : [502, 503, 504].includes(response.status) ? 'Backend inaccessible. Lancez npm run dev depuis la racine / Backend unreachable.'
    : `Erreur de requête / Request failed (HTTP ${response.status}).`;
  return new ApiError(message, response.status, typeof object?.code === 'string' ? object.code : 'HTTP_ERROR');
}

/** Downloads a binary API response without trying to parse it as JSON. */
export async function requestFile(path: string, options: RequestInit = {}, apiBase = '/api') {
  let response: Response;
  try {
    response = await fetch(`${apiBase.replace(/\/$/, '')}${path}`, {
      credentials: 'same-origin',
      ...options,
      headers: {
        ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
        ...options.headers,
      },
    });
  } catch {
    throw new ApiError('Connexion au serveur impossible. Vérifiez le réseau et lancez npm run dev à la racine / Cannot connect to the server.', 0, 'NETWORK_ERROR');
  }
  if (!response.ok) throw await errorFrom(response);
  const disposition = response.headers.get('content-disposition') || '';
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
  const plain = /filename="([^"]+)"/i.exec(disposition)?.[1];
  let filename = plain || 'document';
  if (encoded) { try { filename = decodeURIComponent(encoded); } catch { /* Keep the ASCII fallback. */ } }
  return { blob: await response.blob(), filename, format: response.headers.get('x-docagent-format') || '' };
}

export async function request<T>(path: string, options: RequestInit = {}, apiBase = '/api'): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${apiBase.replace(/\/$/, '')}${path}`, {
    credentials: 'same-origin',
    ...options,
    headers: {
      ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...options.headers,
    },
    });
  } catch {
    throw new ApiError('Connexion au serveur impossible. Vérifiez le réseau et lancez npm run dev à la racine / Cannot connect to the server.', 0, 'NETWORK_ERROR');
  }
  const text = await response.text();
  let data: unknown;
  try { data = JSON.parse(text); } catch { /* Never accept HTML as a successful API response. */ }
  const object = data && typeof data === 'object' && !Array.isArray(data) ? data as Record<string, unknown> : null;
  if (!response.ok) {
    const message = typeof object?.error === 'string' ? object.error
      : response.status === 429 ? 'Trop de requêtes. Patientez avant de réessayer / Too many requests. Please wait.'
      : [502, 503, 504].includes(response.status) ? 'Backend inaccessible. Lancez npm run dev depuis la racine / Backend unreachable.'
      : `Erreur de requête / Request failed (HTTP ${response.status}).`;
    throw new ApiError(message, response.status, typeof object?.code === 'string' ? object.code : 'HTTP_ERROR');
  }
  if (data === undefined || data === null || typeof data !== 'object') {
    throw new ApiError('Réponse API invalide. Vérifiez le proxy /api et le démarrage du backend / Invalid API response. Check the backend and /api proxy.', response.status, 'INVALID_RESPONSE');
  }
  return data as T;
}
