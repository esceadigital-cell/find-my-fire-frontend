// "Download my recommendations": one HTML file the user keeps and can share with a builder, architect or retailer.
// It opens in any browser and prints cleanly. It has the heat need, the recommended fires, every answer,
// the disclaimer, and the answers as JSON (invisible) so Escea staff, or a later "load my answers", can read them back.

import { Match, ShownResult } from "@/lib/filterFires";
import { FUEL_NAMES, INSTALL_TYPES, metres, ruleName } from "@/lib/display";
import { DISCLAIMER, shareHelp } from "@/lib/tips";
import {
    HeatingAnswers,
    HeatingQuestion,
    LocationData,
    PropertyAnswers,
    PropertyQuestion,
    QuestionCategory,
} from "@/types";

export type ReportInput = {
    location: LocationData | null;
    result: ShownResult;
    stepTitles: string[]; // "Location", "The room", then the categories
    categories: QuestionCategory[]; // the categories shown as steps 3, 4 …
    heatDemandQuestions: HeatingQuestion[]; // step 2's questions from Strapi
    heatingAnswers: HeatingAnswers;
    propertyAnswers: PropertyAnswers;
    m2ToHeat: number | null;
    heatShare: number;
    propertyOver2Hectares: boolean | null;
    askedPropertySize: boolean; // property size is only asked in New Zealand
    replacingExistingWoodBurner: boolean | null;
    askedReplacing: boolean; // only asked where the rule cares
    currentBurner: string | null;
    currentBurnerAfterYear: string | null;
    yearAsked: number | null;
    closeText: string; // the explanations under the section headings, as on screen
    moreText: string;
    closestText: string;
};

const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const BURNER_NAMES: Record<string, string> = { uleb: "ULEB", leb: "LEB", older: "Older", unsure: "Not sure" };
const YES_NO: Record<string, string> = { yes: "Yes", no: "No", unsure: "Not sure" };

/** Every answered question that's on screen, as [question, answer], per step */
function answerSteps(input: ReportInput) {
    const steps: { title: string; rows: [string, string][] }[] = [];
    const add = (rows: [string, string][], label: string, value: string | number | null | undefined) => {
        if (value != null && value !== "") rows.push([label, String(value)]);
    };

    // Step 1: Location
    const loc = input.location;
    const s1: [string, string][] = [];
    add(s1, "Country", loc ? (loc.country === "NZ" ? "New Zealand" : "Australia") : null);
    add(s1, "Address", loc?.address);
    add(s1, "Postcode", loc?.postcode);
    if (input.askedPropertySize && input.propertyOver2Hectares !== null)
        add(s1, "Property size", input.propertyOver2Hectares ? "2 hectares or more" : "Under 2 hectares");
    if (input.askedReplacing && input.replacingExistingWoodBurner !== null)
        add(s1, "Replacing an existing wood burner?", input.replacingExistingWoodBurner ? "Yes" : "No");
    if (input.currentBurner) add(s1, "What kind of wood burner is it?", BURNER_NAMES[input.currentBurner]);
    if (input.currentBurnerAfterYear && input.yearAsked !== null)
        add(s1, `Was it installed in ${input.yearAsked + 1} or later?`, YES_NO[input.currentBurnerAfterYear]);
    steps.push({ title: input.stepTitles[0] ?? "Location", rows: s1 });

    // Step 2: The room
    const s2: [string, string][] = [];
    add(s2, "What should be your main source of heat?", `${input.heatShare}% from the fireplace. ${shareHelp(input.heatShare)}`);
    if (input.heatShare > 0) {
        add(s2, "How big is the space it needs to heat? (m²)", input.m2ToHeat != null ? `${input.m2ToHeat} m²` : null);
        heatingRows(input.heatDemandQuestions, input.heatingAnswers, s2);
    }
    steps.push({ title: input.stepTitles[1] ?? "The room", rows: s2 });

    // Steps 3 …: the categories, in order
    input.categories.forEach((c, i) => {
        const rows: [string, string][] = [];
        heatingRows(c.heatingQuestions, input.heatingAnswers, rows);
        propertyRows(c.propertyQuestions, input.propertyAnswers, rows);
        steps.push({ title: input.stepTitles[i + 2] ?? c.name, rows });
    });

    return steps.filter((s) => s.rows.length > 0);
}

// A question and then its follow-ups (only answered follow-ups have an answer, so hidden ones are left out)
function heatingRows(questions: HeatingQuestion[], answers: HeatingAnswers, rows: [string, string][]) {
    for (const q of questions) {
        const a = answers[q.documentId];
        const label = a ? q.options.find((o) => o.id === a.optionId)?.label : undefined;
        if (label) rows.push([q.text, label]);
        if (q.followUps) heatingRows(q.followUps, answers, rows);
    }
}

function propertyRows(questions: PropertyQuestion[], answers: PropertyAnswers, rows: [string, string][]) {
    for (const q of questions) {
        const a = answers[q.documentId];
        if (a?.chosen.length) {
            const value = a.chosen.map((c) => c.label).join(", ");
            rows.push([q.text, q.inputOption === "number" && q.unit ? `${value} ${q.unit}` : value]);
        }
        if (q.followUps) propertyRows(q.followUps, answers, rows);
    }
}

export function buildReport(input: ReportInput): string {
    const r = input.result;
    const kw = r.kwNeeded;
    const forLooks = kw === 0;
    const date = new Date().toLocaleDateString("en-NZ", { day: "numeric", month: "long", year: "numeric" });

    const fire = (m: Match) => {
        const p = m.product;
        const type = [FUEL_NAMES[p.fuelType], p.installType ? INSTALL_TYPES[p.installType] : null]
            .filter(Boolean)
            .join(" · ");
        const under =
            m.kwShort > 0 && kw
                ? `<br><span class="m">${Math.round(m.kwShort * 10) / 10} kW under your ${kw} kW</span>`
                : "";
        return `<tr><td><b>${esc(p.name)}</b><br><span class="m">${esc(type)}</span></td><td>${p.maxOutputKw ?? "–"} kW${under}</td><td>${esc(metres(p.width))}</td></tr>`;
    };
    const section = (title: string, list: Match[], note: string) =>
        list.length
            ? `<section class="grp"><h3>${esc(title)} <span class="m">(${list.length})</span></h3>${note ? `<p class="m note">${esc(note)}</p>` : ""}<table><thead><tr><th>Fire</th><th>Heat output</th><th>Width</th></tr></thead><tbody>${list.map(fire).join("")}</tbody></table></section>`
            : "";

    const steps = answerSteps(input)
        .map(
            (s, i) =>
                `<section class="grp"><h3><span class="num">${i + 1}</span>${esc(s.title)}</h3><table class="ans"><tbody>${s.rows.map(([q, a]) => `<tr><td>${esc(q)}</td><td>${esc(a)}</td></tr>`).join("")}</tbody></table></section>`,
        )
        .join("");

    const loc = input.location;
    const rule = r.ruleProfile;
    const name = ruleName(rule, loc);
    const ruleText = rule?.legalText || rule?.note || "";
    const area = input.m2ToHeat && !forLooks ? Math.round(input.m2ToHeat * 10) / 10 : null;

    // Every stored value, for reading back. Every "<" as <, so the JSON can't end the script early
    const data = JSON.stringify(
        {
            tool: "Fire Finder",
            created: new Date().toISOString(),
            heatNeedKw: kw,
            location: loc
                ? {
                      country: loc.country,
                      address: loc.address,
                      postcode: loc.postcode,
                      region: loc.region,
                      airShed: loc.airShed,
                      climateZone: loc.climateZone?.name ?? null,
                  }
                : null,
            ruleProfile: rule?.name ?? null,
            answers: {
                heatShare: input.heatShare,
                m2ToHeat: input.m2ToHeat,
                propertyOver2Hectares: input.propertyOver2Hectares,
                replacingExistingWoodBurner: input.replacingExistingWoodBurner,
                currentBurner: input.currentBurner,
                currentBurnerAfterYear: input.currentBurnerAfterYear,
                heating: input.heatingAnswers,
                property: input.propertyAnswers,
            },
            fires: {
                best: r.best.map((m) => m.product.name),
                close: r.close.map((m) => m.product.name),
                more: r.more.map((m) => m.product.name),
            },
        },
        null,
        2,
    ).replace(/</g, "\\u003c");

    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Your fire recommendations</title>
<style>body{font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;color:#141414;background:#FBF9F7;max-width:760px;margin:0 auto;padding:32px 20px}h1{font-size:30px;font-weight:500;margin:0 0 4px}h2{font-size:20px;font-weight:500;margin:32px 0 8px;padding-top:16px;border-top:1px solid rgba(20,20,20,.15)}h3{font-size:15px;font-weight:500;margin:18px 0 6px}.m{color:#5f5e5c;font-size:13px;font-weight:400}table{width:100%;border-collapse:collapse;font-size:14px}th,td{text-align:left;padding:8px 10px;border-bottom:1px solid rgba(20,20,20,.1);vertical-align:top}th{font-size:11px;font-weight:500;letter-spacing:.07em;text-transform:uppercase;color:#5f5e5c}.ans td:first-child{width:52%;color:#5f5e5c}table:not(.ans){table-layout:fixed}table:not(.ans) th:first-child{width:52%}.need{display:flex;gap:24px;flex-wrap:wrap;background:#fff;border:1px solid rgba(20,20,20,.1);border-radius:6px;padding:14px 16px}.need b{display:block;font-size:22px;font-weight:500}.disc{font-size:12px;color:#5f5e5c;margin-top:32px}.grp{background:#fff;border:1px solid rgba(20,20,20,.1);border-radius:6px;padding:4px 16px 8px;margin:0 0 16px;break-inside:avoid}.grp h3{font-size:17px;margin:14px 0 8px;display:flex;align-items:baseline;gap:8px}.grp .note{margin:-4px 0 6px}.grp tr:last-child td{border-bottom:0}.num{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:50%;background:#141414;color:#FBF9F7;font-size:12px;font-weight:500;flex:none;align-self:center}@media print{body{background:#fff}}</style></head><body>
<h1>Your fire recommendations</h1><p class="m">From the Fire Finder · ${esc(date)}</p>
<h2>What your home needs</h2><div class="need"><div><span class="m">Heat needed</span><b>${kw === null ? "–" : forLooks ? "Any (ambience only)" : `${kw} kW`}</b></div><div><span class="m">Space</span><b>${area ? `${area} m²` : "–"}</b></div><div><span class="m">Climate</span><b>${loc?.climateZone ? `${esc(loc.climateZone.name)} zone` : "–"}</b></div><div><span class="m">Region</span><b>${esc(loc?.region ?? "–")}</b></div></div>
${name && ruleText ? `<p>Local rule: <b>${esc(name)}</b>. ${esc(ruleText)}</p>` : ""}
<h2>Recommended fires</h2>
${section("Best for your home", r.best, r.closest ? input.closestText : "")}${section("Close to your heat requirement", r.close, input.closeText)}${section("You might love these too", r.more, input.moreText)}
${!r.best.length && !r.close.length && !r.more.length ? "<p>No fires match these answers.</p>" : ""}
<h2>Your answers</h2>${steps}
<p class="disc">${esc(DISCLAIMER)}</p>
<script type="application/json" id="fire-finder-answers">${data}</script>
</body></html>`;
}

/** Saves the report as fire-recommendations.html, with a normal browser download */
export function downloadReport(html: string) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([html], { type: "text/html" }));
    a.download = "fire-recommendations.html";
    document.body.appendChild(a);
    a.click();
    window.setTimeout(() => {
        URL.revokeObjectURL(a.href);
        a.remove();
    }, 1000);
}
