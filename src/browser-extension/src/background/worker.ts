/**
 * Background-Worker der Erweiterung.
 *
 * Chrome: Service-Worker; Firefox: Event-Page (Background-Script).
 *
 * Aufgaben:
 *  - Klick auf das Erweiterungs-Symbol öffnet die Startseite in einem Tab.
 *  - Führt HTTP-Requests im Auftrag der Erweiterungsseiten aus. Da die Hosts
 *    in `host_permissions` eingetragen sind, gelten hier keine
 *    CORS-Einschränkungen.
 */
import { base64ToBytes, bytesToBase64 } from '../shared/base64';
import { isAllowedUrl } from '../shared/hosts';
import type {
  HttpRequest,
  HttpResponse,
  RequestBody,
  WorkerMessage,
  WorkerReply,
} from '../shared/messages';

/** Wie oft bei HTTP 429 (Rate-Limit) erneut versucht wird. */
const MAX_RATE_LIMIT_RETRIES = 3;
/** Wartezeit, falls der Server keinen Retry-After-Header schickt. */
const DEFAULT_RETRY_DELAY_MS = 10_000;

chrome.action.onClicked.addListener(() => {
  void chrome.tabs.create({ url: chrome.runtime.getURL('pages/index.html') });
});

chrome.runtime.onMessage.addListener((message: WorkerMessage, sender, sendResponse) => {
  // Nur Nachrichten von eigenen Erweiterungsseiten akzeptieren.
  if (sender.id !== chrome.runtime.id) return false;

  switch (message?.type) {
    case 'http':
      handleHttp(message.request).then(sendResponse, (err: unknown) =>
        sendResponse({ ok: false, error: errorText(err) } satisfies WorkerReply<never>),
      );
      return true; // Antwort erfolgt asynchron
    default:
      return false;
  }
});

async function handleHttp(req: HttpRequest): Promise<WorkerReply<HttpResponse>> {
  if (!isAllowedUrl(req.url)) {
    return {
      ok: false,
      error:
        `Zugriff auf ${req.url} ist nicht erlaubt. ` +
        'Der Host muss in src/shared/hosts.ts eingetragen werden.',
    };
  }

  const init: RequestInit = {
    method: req.method ?? 'GET',
    headers: new Headers(req.headers ?? {}),
    credentials: 'omit',
  };
  if (req.body) applyBody(init, req.body);

  let response = await fetch(req.url, init);
  for (let attempt = 0; response.status === 429 && attempt < MAX_RATE_LIMIT_RETRIES; attempt++) {
    await sleep(retryDelay(response));
    response = await fetch(req.url, init);
  }

  const headers: Record<string, string> = {};
  response.headers.forEach((value, key) => (headers[key] = value));

  return {
    ok: true,
    result: {
      ok: response.ok,
      status: response.status,
      statusText: response.statusText,
      headers,
      body: await readBody(response, req.responseType ?? 'json'),
    },
  };
}

function applyBody(init: RequestInit, body: RequestBody): void {
  const headers = init.headers as Headers;
  switch (body.kind) {
    case 'json':
      init.body = JSON.stringify(body.value);
      if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
      break;
    case 'text':
      init.body = body.value;
      if (body.contentType) headers.set('Content-Type', body.contentType);
      break;
    case 'bytes':
      init.body = base64ToBytes(body.base64);
      if (body.contentType) headers.set('Content-Type', body.contentType);
      break;
    case 'multipart': {
      const form = new FormData();
      for (const part of body.parts) {
        if ('base64' in part) {
          const blob = new Blob([base64ToBytes(part.base64)], { type: part.contentType });
          form.append(part.name, blob, part.filename);
        } else {
          form.append(part.name, part.value);
        }
      }
      init.body = form;
      // Content-Type (mit boundary) setzt fetch selbst.
      headers.delete('Content-Type');
      break;
    }
  }
}

async function readBody(response: Response, type: HttpRequest['responseType']): Promise<unknown> {
  if (response.status === 204) return null;
  switch (type) {
    case 'bytes':
      return bytesToBase64(new Uint8Array(await response.arrayBuffer()));
    case 'text':
      return response.text();
    case 'json':
    default: {
      const text = await response.text();
      if (!text) return null;
      try {
        return JSON.parse(text);
      } catch {
        // Bei Fehlerseiten o.ä. den Text zurückgeben, damit er angezeigt werden kann.
        return text;
      }
    }
  }
}

function retryDelay(response: Response): number {
  const header = response.headers.get('Retry-After');
  if (header) {
    const seconds = Number(header);
    if (!Number.isNaN(seconds)) return seconds * 1000;
    const date = Date.parse(header);
    if (!Number.isNaN(date)) return Math.max(0, date - Date.now());
  }
  return DEFAULT_RETRY_DELAY_MS;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function errorText(err: unknown): string {
  return err instanceof Error ? `${err.name}: ${err.message}` : String(err);
}
