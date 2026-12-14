// Receives a visit from the browser (see lib/log.ts) and saves it in Strapi's Finder Log.
// One entry per visit: if the visit was sent before (same sessionId), that entry is overwritten.
// The token stays on the server, and can only find, create and update Finder Log entries.
// Only the known fields are passed on: never the user's IP, address or anything else.

const STRAPI_URL = process.env.STRAPI_URL ?? "http://localhost:1337";
const STRAPI_LOG_TOKEN = process.env.STRAPI_LOG_TOKEN;

const MAX_BYTES = 50_000; // a normal visit is a few kB
const text = (v: unknown, max = 200) =>
    typeof v === "string" ? v.slice(0, max) : null;

export async function POST(request: Request) {
    // No token set (e.g. locally): logging is just off
    if (!STRAPI_LOG_TOKEN) return new Response(null, { status: 204 });

    const raw = await request.text();
    if (raw.length > MAX_BYTES) return new Response(null, { status: 413 });

    let body: Record<string, unknown>;
    try {
        body = JSON.parse(raw);
    } catch {
        return new Response(null, { status: 400 });
    }

    const sessionId = text(body.sessionId, 64);
    if (!sessionId) return new Response(null, { status: 400 });

    const entry = {
        sessionId,
        brand: text(body.brand),
        country: text(body.country, 2),
        postcode: text(body.postcode, 10),
        region: text(body.region),
        airShed: text(body.airShed),
        ruleProfile: text(body.ruleProfile),
        data: {
            startedAt: text(body.startedAt, 40),
            answers: body.answers ?? {},
            kwNeeded: typeof body.kwNeeded === "number" ? body.kwNeeded : null,
            lists: body.lists ?? {},
            clicks: Array.isArray(body.clicks) ? body.clicks.slice(0, 200) : [],
        },
    };

    const headers = {
        Authorization: `Bearer ${STRAPI_LOG_TOKEN}`,
        "Content-Type": "application/json",
    };

    // Sent before? (the user left, came back and left again) Then overwrite that entry
    const found = await fetch(
        `${STRAPI_URL}/api/finder-logs?filters[sessionId][$eq]=${encodeURIComponent(sessionId)}&fields[0]=sessionId`,
        { headers, cache: "no-store" },
    );
    const existing: string | undefined = found.ok
        ? (await found.json()).data?.[0]?.documentId
        : undefined;

    const res = await fetch(
        existing
            ? `${STRAPI_URL}/api/finder-logs/${existing}`
            : `${STRAPI_URL}/api/finder-logs`,
        {
            method: existing ? "PUT" : "POST",
            headers,
            body: JSON.stringify({ data: entry }),
        },
    );
    if (!res.ok) console.error(`Finder Log: Strapi responded ${res.status}`);

    // The browser doesn't wait for an answer (sendBeacon), so it's always "fine"
    return new Response(null, { status: 204 });
}
