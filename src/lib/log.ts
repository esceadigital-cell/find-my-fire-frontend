// Anonymous usage log: what people answered and which fires they got and clicked.
// One record per visit, sent once when the user leaves the page (or switches tab), via /api/log.
// Never the address: only the postcode and the area's region, air shed and rule profile.

import { FilterResult, Match } from "@/lib/filterFires";
import {
    HeatingAnswers,
    HeatingQuestion,
    LocationData,
    Product,
    PropertyAnswers,
    PropertyQuestion,
    QuestionCategory,
} from "@/types";

type LoggedFire = { id: string; name: string };

export type LogSnapshot = {
    brand: string; // the brand page, e.g. "stoke", or "main"
    country: string | null;
    postcode: string | null;
    region: string | null;
    airShed: string | null;
    ruleProfile: string | null;
    answers: Record<string, string | number | boolean | null>; // question → answer, as the user saw them
    kwNeeded: number | null;
    lists: { best: LoggedFire[]; close: LoggedFire[]; more: LoggedFire[] };
};

type LogClick = {
    action: "open" | "link" | "where to buy";
    product: string | null; // the fire's name (none for "where to buy")
    productId: string | null;
    list: "best" | "close" | "more" | null; // which list the fire was in
    position: number | null; // its place in that list, from 1
    at: string;
};

// A random ID for this visit only: no cookie, nothing kept after the page closes
const sessionId =
    typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const startedAt = new Date().toISOString();

let snapshot: LogSnapshot | null = null;
const clicks: LogClick[] = [];
let lastSent = ""; // what was sent last, so the same visit isn't sent twice

/** The latest answers and lists. Called from FireFinder whenever they change, once the fires are shown */
export function setLogSnapshot(next: LogSnapshot) {
    snapshot = next;
}

/** A click on a fire (or "Where to Buy"). Kept until the visit is sent */
export function logClick(action: LogClick["action"], product: Product | null = null) {
    let list: LogClick["list"] = null;
    let position: number | null = null;
    if (product && snapshot) {
        for (const name of ["best", "close", "more"] as const) {
            const i = snapshot.lists[name].findIndex((f) => f.id === product.documentId);
            if (i !== -1) {
                list = name;
                position = i + 1;
                break;
            }
        }
    }
    clicks.push({
        action,
        product: product?.name ?? null,
        productId: product?.documentId ?? null,
        list,
        position,
        at: new Date().toISOString(),
    });
}

/** Sends the visit, if the user got to the fires and something changed since the last send */
function send() {
    if (!snapshot) return; // never got to the fires: nothing to log
    const body = JSON.stringify({ sessionId, startedAt, ...snapshot, clicks });
    if (body === lastSent) return;
    lastSent = body;
    // sendBeacon is made for this: it still goes through while the page is closing
    navigator.sendBeacon("/api/log", new Blob([body], { type: "application/json" }));
}

/** Sends the visit when the page is hidden or closed. Returns a cleanup for useEffect */
export function startLogging() {
    const onHide = () => {
        if (document.visibilityState === "hidden") send();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", send);
    return () => {
        document.removeEventListener("visibilitychange", onHide);
        window.removeEventListener("pagehide", send);
    };
}

// ---------- Building the snapshot ----------

/** Every question, follow-ups included, by documentId */
function questionsById(categories: QuestionCategory[], heatDemand: HeatingQuestion[]) {
    const heating = new Map<string, HeatingQuestion>();
    const addHeating = (q: HeatingQuestion) => {
        heating.set(q.documentId, q);
        q.followUps?.forEach(addHeating);
    };
    const property = new Map<string, PropertyQuestion>();
    const addProperty = (q: PropertyQuestion) => {
        property.set(q.documentId, q);
        q.followUps?.forEach(addProperty);
    };
    categories.forEach((c) => {
        c.heatingQuestions.forEach(addHeating);
        c.propertyQuestions.forEach(addProperty);
    });
    heatDemand.forEach(addHeating);
    return { heating, property };
}

const fires = (matches: Match[]): LoggedFire[] =>
    matches.map((m) => ({ id: m.product.documentId, name: m.product.name }));

export function buildLogSnapshot(input: {
    brand: string | undefined;
    location: LocationData | null;
    result: FilterResult;
    categories: QuestionCategory[];
    heatDemandQuestions: HeatingQuestion[];
    heatingAnswers: HeatingAnswers;
    propertyAnswers: PropertyAnswers;
    m2ToHeat: number | null;
    heatShare: number;
    propertyOver2Hectares: boolean | null;
    replacingExistingWoodBurner: boolean | null;
    currentBurner: string | null;
    currentBurnerAfterYear: string | null;
}): LogSnapshot {
    const { heating, property } = questionsById(input.categories, input.heatDemandQuestions);

    // The questions the app asks itself, then the ones from Strapi, by their text
    const answers: LogSnapshot["answers"] = {
        "Area to heat (m²)": input.m2ToHeat,
        "Share of the room the fire heats (%)": input.heatShare,
        "Property over 2 hectares": input.propertyOver2Hectares,
        "Replacing an existing wood burner": input.replacingExistingWoodBurner,
        "Kind of wood burner replaced": input.currentBurner,
        "Wood burner installed after the rule's year": input.currentBurnerAfterYear,
    };
    for (const [id, a] of Object.entries(input.heatingAnswers)) {
        const q = heating.get(id);
        if (!q) continue;
        answers[q.text] = q.options.find((o) => o.id === a.optionId)?.label ?? null;
    }
    for (const [id, a] of Object.entries(input.propertyAnswers)) {
        const q = property.get(id);
        if (!q || !a.chosen.length) continue;
        answers[q.text] = a.chosen.map((c) => c.label).join(", ");
    }

    return {
        brand: input.brand ?? "main",
        country: input.location?.country ?? null,
        postcode: input.location?.postcode ?? null,
        region: input.location?.region ?? null,
        airShed: input.location?.airShed ?? null,
        ruleProfile: input.result.ruleProfile?.name ?? null,
        answers,
        kwNeeded: input.result.kwNeeded,
        lists: {
            best: fires(input.result.best),
            close: fires(input.result.close),
            more: fires(input.result.more),
        },
    };
}
