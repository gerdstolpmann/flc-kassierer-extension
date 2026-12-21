import type { HttpRequest, HttpResponse, WorkerMessage, WorkerReply } from './messages';

/** Fehler eines HTTP-Requests (Netzwerkfehler oder Status außerhalb 2xx). */
export class HttpError extends Error {
  constructor(
    message: string,
    readonly response?: HttpResponse,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

/**
 * Führt einen HTTP-Request über den Background-Worker aus.
 *
 * Alle Web-Requests der Erweiterung laufen über diese Funktion, damit sie
 * vom Worker mit den Host-Berechtigungen des Manifests (ohne CORS)
 * ausgeführt werden.
 *
 * Wirft `HttpError`, wenn der Request fehlschlägt oder der Status nicht 2xx ist
 * (außer `allowErrorStatus` ist gesetzt).
 */
export async function request(
  req: HttpRequest,
  opts: { allowErrorStatus?: boolean } = {},
): Promise<HttpResponse> {
  const message: WorkerMessage = { type: 'http', request: req };
  const reply = (await chrome.runtime.sendMessage(message)) as
    | WorkerReply<HttpResponse>
    | undefined;
  if (!reply) {
    throw new HttpError('Keine Antwort vom Background-Worker erhalten.');
  }
  if (!reply.ok) {
    throw new HttpError(reply.error);
  }
  const res = reply.result;
  if (!res.ok && !opts.allowErrorStatus) {
    const method = req.method ?? 'GET';
    throw new HttpError(
      `${method} ${req.url} fehlgeschlagen: HTTP ${res.status} ${res.statusText}` +
        describeBody(res.body),
      res,
    );
  }
  return res;
}

function describeBody(body: unknown): string {
  if (body === undefined || body === null || body === '') return '';
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return `\n${text.length > 500 ? text.slice(0, 500) + ' …' : text}`;
}
