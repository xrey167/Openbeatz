import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

const MAX_REQUEST_BYTES = 128 * 1024;
const USERINFO_TIMEOUT_MS = 15_000;
const providerCodePattern = /^[a-z][a-z0-9_-]{0,63}$/;
const restrictedContextKey =
  /(?:email|phone|address|token|secret|password|recipient|attachment|body|html)/i;
const restrictedMessageContent =
  /(?:[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+|\b(?:email|e-mail|telephone|tel|phone|mobile|address|anschrift|kontakt|recipient|empfanger|empfaenger|attachment|anhang)\s*[:=]|(?<!\w)(?:\+|00)\d(?:[\s()./-]*\d){6,14}(?!\w)|(?<!\w)0\d{2,4}(?:[\s/-]*\d){4,12}(?!\w))/i;

const json = (response, status, body) => {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(body));
};

const readJson = async (request, maximum) => {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    const bytes = Buffer.from(chunk);
    size += bytes.length;
    if (size > maximum) throw new Error("request_too_large");
    chunks.push(bytes);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new Error("invalid_json");
  }
};

const record = (value) =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value : null;

const bearerToken = (value) => {
  if (typeof value !== "string" || !value.startsWith("Bearer ")) return null;
  const token = value.slice("Bearer ".length).trim();
  return token && !/\s/.test(token) ? token : null;
};

const hasRestrictedContext = (value) => {
  if (Array.isArray(value)) return value.some(hasRestrictedContext);
  const values = record(value);
  if (!values) return false;
  return Object.entries(values).some(
    ([key, nested]) => restrictedContextKey.test(key) || hasRestrictedContext(nested)
  );
};

const messagesAreValid = (messages) =>
  messages.length > 0 &&
  messages.every((message) => {
    const value = record(message);
    return (
      value &&
      Object.keys(value).every((key) => key === "role" || key === "content") &&
      ["system", "user", "assistant"].includes(value.role) &&
      typeof value.content === "string" &&
      value.content.trim() &&
      value.content.length <= 4000
    );
  });

const hasRestrictedMessage = (messages) =>
  messages.some((message) => restrictedMessageContent.test(message.content));

const validateRequest = (body) => {
  const envelope = record(body);
  const params = record(envelope?.params);
  const arguments_ = record(params?.arguments);
  if (
    envelope?.jsonrpc !== "2.0" ||
    (typeof envelope.id !== "string" && typeof envelope.id !== "number") ||
    envelope.method !== "tools/call" ||
    params?.name !== "openbeatz.agent.respond" ||
    arguments_?.contractVersion !== "1.0" ||
    typeof arguments_.requestId !== "string" ||
    typeof arguments_.providerCode !== "string" ||
    !providerCodePattern.test(arguments_.providerCode) ||
    typeof arguments_.capability !== "string" ||
    !Array.isArray(arguments_.messages) ||
    !record(arguments_.context)
  ) {
    return null;
  }
  if (!messagesAreValid(arguments_.messages)) return null;
  if (hasRestrictedContext(arguments_.context)) return { error: "restricted_context" };
  if (hasRestrictedMessage(arguments_.messages)) return { error: "restricted_message" };
  return { id: envelope.id, arguments_ };
};

const resultFor = (id) => ({
  jsonrpc: "2.0",
  id,
  result: {
    content: [{ type: "text", text: "Reference agent accepted the aggregate campaign context." }],
    structuredContent: {
      text: "Reference agent accepted the aggregate campaign context.",
      sources: [{ label: "server_authorized_campaign_context" }],
      suggestedActions: []
    }
  }
});

/**
 * Local contract agent. Production callers must inject a verifier that validates delegated OAuth
 * tokens at the relevant issuer; this module deliberately has no static bearer-token mode.
 */
export const createOpenBeatzAiReferenceAgent = ({
  verifyBearer,
  responseTransport = "json",
  maxRequestBytes = MAX_REQUEST_BYTES
} = {}) => {
  if (typeof verifyBearer !== "function") throw new Error("verifyBearer is required");
  if (responseTransport !== "json" && responseTransport !== "sse")
    throw new Error("responseTransport must be json or sse");

  return createServer(async (request, response) => {
    if (request.method === "GET" && request.url === "/healthz")
      return json(response, 200, { status: "ok" });
    if (request.url !== "/mcp") return json(response, 404, { error: "not_found" });
    if (request.method !== "POST") return json(response, 405, { error: "method_not_allowed" });

    const token = bearerToken(request.headers.authorization);
    if (!token) return json(response, 401, { error: "unauthorized" });

    let input;
    try {
      input = validateRequest(await readJson(request, maxRequestBytes));
    } catch (error) {
      return json(
        response,
        error instanceof Error && error.message === "request_too_large" ? 413 : 400,
        {
          error:
            error instanceof Error && error.message === "request_too_large"
              ? "request_too_large"
              : "invalid_request"
        }
      );
    }
    if (!input) return json(response, 400, { error: "invalid_request" });
    if ("error" in input) return json(response, 400, { error: input.error });

    try {
      const identity = await verifyBearer(input.arguments_.providerCode, token);
      if (!record(identity) || typeof identity.subject !== "string" || !identity.subject) {
        return json(response, 401, { error: "unauthorized" });
      }
    } catch {
      return json(response, 401, { error: "unauthorized" });
    }

    const result = resultFor(input.id);
    if (responseTransport === "sse") {
      response.writeHead(200, {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-store"
      });
      response.end(`event: message\ndata: ${JSON.stringify(result)}\n\n`);
      return;
    }
    return json(response, 200, result);
  });
};

export const createUserInfoVerifier =
  (userInfoUrls, { fetchImpl = fetch, timeoutMs = USERINFO_TIMEOUT_MS } = {}) =>
  async (providerCode, token) => {
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1)
      throw new Error("timeoutMs must be a positive integer");
    const endpoint = userInfoUrls[providerCode];
    if (typeof endpoint !== "string") return null;
    try {
      const response = await fetchImpl(endpoint, {
        headers: { authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(timeoutMs)
      });
      if (!response.ok) return null;
      const payload = record(await response.json());
      return typeof payload?.sub === "string" ? { subject: payload.sub } : null;
    } catch {
      return null;
    }
  };

const startFromEnvironment = () => {
  let userInfoUrls;
  try {
    userInfoUrls = JSON.parse(process.env.OPENBEATZ_AI_REFERENCE_USERINFO_URLS_JSON ?? "{}");
  } catch {
    throw new Error("OPENBEATZ_AI_REFERENCE_USERINFO_URLS_JSON must be valid JSON");
  }
  if (!record(userInfoUrls))
    throw new Error("OPENBEATZ_AI_REFERENCE_USERINFO_URLS_JSON must be an object");
  for (const endpoint of Object.values(userInfoUrls)) {
    let url;
    try {
      url = new URL(endpoint);
    } catch {
      throw new Error("OPENBEATZ_AI_REFERENCE_USERINFO_URLS_JSON must contain HTTPS URLs");
    }
    if (url.protocol !== "https:")
      throw new Error("OPENBEATZ_AI_REFERENCE_USERINFO_URLS_JSON must contain HTTPS URLs");
  }
  const port = Number(process.env.PORT ?? "4010");
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("PORT must be a valid TCP port");
  const server = createOpenBeatzAiReferenceAgent({
    verifyBearer: createUserInfoVerifier(userInfoUrls),
    responseTransport:
      process.env.OPENBEATZ_AI_REFERENCE_RESPONSE_TRANSPORT === "sse" ? "sse" : "json"
  });
  server.listen(port, process.env.BIND_HOST ?? "127.0.0.1", () => {
    process.stdout.write(
      JSON.stringify({ event: "openbeatz_ai_reference_agent.listening", port }) + "\n"
    );
  });
};

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  startFromEnvironment();
