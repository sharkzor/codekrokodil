export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Kleine fetch-wrapper. De X-CK-header is een CSRF-bescherming (alleen eigen pagina's sturen hem mee). */
export async function api(method, path, body, { keepalive = false } = {}) {
  let res;
  try {
    res = await fetch(path, {
      method,
      credentials: 'same-origin',
      keepalive,
      headers: { 'Content-Type': 'application/json', 'X-CK': '1' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'Geen verbinding met de server.');
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* geen JSON */
  }
  if (!res.ok) throw new ApiError(res.status, data?.error || 'Er ging iets mis.');
  return data;
}
