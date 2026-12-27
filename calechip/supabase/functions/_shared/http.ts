// Response envelope shared with the other mock backends (server-a, ricotdin, risk-tracker):
//   { success: true, code, data }  /  { success: false, error: { code, message, details } }

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export function ok(code: string, data: unknown): Response {
  return json(200, { success: true, code, data });
}

/** The bearer token of the request, or 401. */
export function bearer(req: Request): string {
  const match = /^Bearer\s+(.+)$/i.exec(req.headers.get("Authorization") ?? "");
  if (!match) throw new HttpError(401, "unauthorized", "Thiếu header Authorization: Bearer <token>");
  return match[1].trim();
}

/** Starts the function: answers CORS preflight, checks the method, turns thrown errors into the envelope. */
export function serve(method: "GET" | "POST", handler: (req: Request) => Promise<Response>): void {
  Deno.serve(async (req) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
    try {
      if (req.method !== method) throw new HttpError(405, "method_not_allowed", `Chỉ hỗ trợ ${method}`);
      return await handler(req);
    } catch (err) {
      if (err instanceof HttpError) {
        return json(err.status, { success: false, error: { code: err.code, message: err.message, details: null } });
      }
      console.error(err);
      return json(500, { success: false, error: { code: "internal_error", message: "Lỗi máy chủ", details: null } });
    }
  });
}
