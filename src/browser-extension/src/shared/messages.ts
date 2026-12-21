/**
 * Nachrichtenformat zwischen den Erweiterungsseiten und dem Background-Worker.
 *
 * Nachrichten werden von `runtime.sendMessage` als JSON serialisiert.
 * Binärdaten (z.B. PDF-Dateien) werden deshalb Base64-kodiert übertragen.
 */

export type RequestBody =
  | { kind: 'json'; value: unknown }
  | { kind: 'text'; value: string; contentType?: string }
  | { kind: 'bytes'; base64: string; contentType?: string }
  | { kind: 'multipart'; parts: MultipartPart[] };

export type MultipartPart =
  | { name: string; value: string }
  | { name: string; filename: string; contentType: string; base64: string };

export type ResponseType = 'json' | 'text' | 'bytes';

export interface HttpRequest {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: RequestBody;
  /** Wie der Response-Body zurückgegeben werden soll (Standard: "json"). */
  responseType?: ResponseType;
}

export interface HttpResponse {
  ok: boolean;
  status: number;
  statusText: string;
  headers: Record<string, string>;
  /** JSON-Wert, Text oder Base64-String – je nach `responseType`. */
  body: unknown;
}

export interface FetchMessage {
  type: 'http';
  request: HttpRequest;
}

export type WorkerMessage = FetchMessage;

export type WorkerReply<T> = { ok: true; result: T } | { ok: false; error: string };
