import {
    ClimateZone,
    CurrentBurner,
    InstalledAfterYear,
    HeatingAnswers,
    Operator,
    Product,
    PropertyAnswer,
    PropertyAnswers,
    PropertyQuestion,
    RuleProfile,
} from "@/types";

type FilterInput = {
    products: Product[];
    country: "NZ" | "AU" | null;
    m2ToHeat: number | null;
    climateZone: ClimateZone | null;
    airShedRule: RuleProfile | null;
    regionRule: RuleProfile | null;
    propertyOver2Hectares: boolean | null;
    replacingExistingWoodBurner: boolean | null;
    currentBurner: CurrentBurner | null; // only asked when the rule has allowLebWhenReplacingLeb
    currentBurnerAfterYear: InstalledAfterYear | null; // only asked when the rule has replacedInstalledAfter
    heatingAnswers: HeatingAnswers;
    propertyAnswers: PropertyAnswers;
    /** how much of the room the fire is to heat, 0–100 %. At 0 the fire is only for looks */
    heatShare: number;
};

// A fire up to this many kW below the heat need is "close": it goes in its own list instead of being removed
const CLOSE_KW = 1.1;

export type Match = {
    product: Product;
    missCount: number; // how many soft-filtering answers it doesn't match (0 = matches all of them)
    kwShort: number; // how many kW below the heat need it is (0 when it's enough)
};

export type FilterResult = {
    kwNeeded: number | null; // rounded up to one decimal: shown to the user and used for filtering
    best: Match[]; // every answer met, and enough heat
    close: Match[]; // every answer met, but up to 1.1 kW short of the heat need
    more: Match[]; // a soft-filtering answer missed (enough heat, or up to 1.1 kW short)
    ruleProfile: RuleProfile | null; // the rule that applies at the address
};

/** The lists as they're shown: filterFires' result, with fires moved up into Best when it's empty */
export type ShownResult = FilterResult & {
    under: boolean; // Best shows the close fires: none meet the full heat need
    closest: boolean; // Best shows the "You might love these too" fires: none match every answer
};

/**
 * So "Best for your home" is never a dead end while other fires suit the home:
 * 1. no best matches but some close ones: the close ones become Best
 * 2. no best and no close, but some "You might love these too": those become Best
 * filterFires itself is unchanged; this runs on its result.
 */
export function showResult(raw: FilterResult): ShownResult {
    if (raw.best.length === 0 && raw.close.length > 0)
        return { ...raw, best: raw.close, close: [], under: true, closest: false };
    if (raw.best.length === 0 && raw.close.length === 0 && raw.more.length > 0)
        return { ...raw, best: raw.more, more: [], under: false, closest: true };
    return { ...raw, under: false, closest: false };
}

/**
 * The rule profile that applies: the air shed's rule if there is one and it applies for the property size,
 * otherwise the region's (if it applies). Without an air shed rule, the region's is checked directly.
 * Also used by the sidebar, to know which replacement questions to ask.
 */
export function pickRuleProfile(
    airShedRule: RuleProfile | null,
    regionRule: RuleProfile | null,
    propertyOver2Hectares: boolean | null,
): RuleProfile | null {
    const appliesToSize = (rule: RuleProfile) =>
        !rule.propertySize ||
        rule.propertySize === "all" ||
        (rule.propertySize === "over 2ha") === (propertyOver2Hectares === true);

    if (airShedRule && appliesToSize(airShedRule)) return airShedRule;
    if (regionRule && appliesToSize(regionRule)) return regionRule;
    return null;
}

/** Does the rule care whether an existing wood burner is being replaced? Otherwise the question isn't asked */
export function caresAboutReplacement(rule: RuleProfile | null) {
    return (
        rule?.installation === "replacement only" ||
        rule?.installation === "no new build" ||
        !!rule?.allowLebWhenReplacingLeb ||
        !!rule?.replacedInstalledAfter
    );
}

export function filterFires(input: FilterInput): FilterResult {

    // Rule profile: the air shed's rule if it applies for the property size, otherwise the region's (see pickRuleProfile)
    const ruleProfile = pickRuleProfile(
        input.airShedRule,
        input.regionRule,
        input.propertyOver2Hectares,
    );

    // Without a country, a room size and a climate zone, there's nothing to calculate yet
    if (
        !input.country ||
        !input.climateZone ||
        (input.heatShare > 0 && !input.m2ToHeat)
    ) {
        return {
            kwNeeded: null,
            best: [],
            close: [],
            more: [],
            ruleProfile,
        };
    }

    //Heat
    const m2ToHeat = input.m2ToHeat ?? 0;
    const heatingAnswers = input.heatingAnswers;
    const climateZone = input.climateZone;

    let modifiers = 0;
    for (const answer of Object.values(heatingAnswers)) {
        modifiers += answer.modifier;
    }

    const m2PerKw = Math.max(1, climateZone.baseM2PerKw + modifiers); // Never below 1 m² per kW, so lots of negative answers can't make it zero or negative

    // The room's need, times the share the fire is to cover. At 0 % that's 0, so every fire passes the heat check
    const kwNeeded = (m2ToHeat / m2PerKw) * (input.heatShare / 100);
    // Up to one decimal. The tiny tolerance stops rounding errors (0.30000000000000004) from rounding up to 0.4
    const kwNeededRoundedUp = Math.ceil(kwNeeded * 10 - 1e-9) / 10;

    //Rule profile
    /*let ruleProfile: RuleProfile | null = input.ruleProfile;

    if (
        ruleProfile &&
        ruleProfile.propertySize &&
        ruleProfile.propertySize !== "all"
    ) {
        const isOver2Hectares = input.propertyOver2Hectares === true;
        const ruleIsForOver2Hectares = ruleProfile.propertySize === "over 2ha";
        if (isOver2Hectares !== ruleIsForOver2Hectares) ruleProfile = null; // the rule does not apply for this property size
    }*/

    // Some areas only allow a wood fire that replaces an existing one
    const onlyReplacements =
        ruleProfile?.installation === "replacement only" ||
        ruleProfile?.installation === "no new build";
    // A wood burner installed before the rule's year doesn't count as a replacement (Nelson). "Not sure" doesn't count either
    const isReplacement =
        input.replacingExistingWoodBurner === true &&
        (!ruleProfile?.replacedInstalledAfter ||
            input.currentBurnerAfterYear === "yes");
    const woodBlocked = onlyReplacements && !isReplacement;

    // Replacing an LEB can lift the ULEB requirement, so LEBs are allowed too (Nelson). "Not sure" keeps it
    const ulebRequired =
        !!ruleProfile?.requireUleb &&
        !(
            isReplacement &&
            ruleProfile.allowLebWhenReplacingLeb &&
            input.currentBurner === "leb"
        );

    // Property answers: leave out the ones that don't filter, then split them into requirements and preferences
    const activeAnswers = Object.values(input.propertyAnswers).filter(
        (answer) =>
            answer.productProperty && // linked to a property on the product
            answer.chosen.length > 0 && // something is chosen
            answer.chosen.every(
                (c) => c.filterValue !== null && c.filterValue !== "",
            ), // e.g. "No preference" has no value
    );

    const hardFilteringAnswers = activeAnswers.filter(
        (answer) => answer.isHardFiltering,
    );
    const softFilteringAnswers = activeAnswers.filter(
        (answer) => !answer.isHardFiltering,
    );

    const best: Match[] = [];
    const close: Match[] = [];
    const more: Match[] = [];

    // The lowest output still shown: the need minus 1.1 kW (no lower limit when the fire is just for looks)
    const lowestKw =
        kwNeededRoundedUp > 0
            ? Math.round((kwNeededRoundedUp - CLOSE_KW) * 10) / 10
            : 0;

    //Looping through every product
    for (const product of input.products) {
        //country
        if (!product.markets.some((market) => market.code === input.country))
            continue;

        //heat
        if ((product.maxOutputKw ?? 0) < lowestKw) continue;

        //Rule profile (only wood fires have rules)
        if (product.fuelType === "wood") {
            if (woodBlocked) continue; // this area only allows a wood fire that replaces an existing one
            if (ruleProfile && !meetsRule(product, ruleProfile, ulebRequired)) continue;
        }

        // Hard filtering: one miss removes the fire
        let failsHardFilter = false;
        for (const answer of hardFilteringAnswers) {
            if (!matches(product, answer)) {
                failsHardFilter = true;
                break;
            }
        }
        if (failsHardFilter) continue;

        // Soft filtering: how many it doesn't match (any miss moves it down)
        let missCount = 0;
        for (const answer of softFilteringAnswers) {
            if (!matches(product, answer)) missCount++;
        }

        // How far below the need the fire is (0 when it's enough)
        const kwShort = Math.max(
            0,
            Math.round((kwNeededRoundedUp - (product.maxOutputKw ?? 0)) * 10) /
            10,
        );

        const match = { product, missCount, kwShort };

        if (missCount > 0)
            more.push(match); // a soft-filtering answer missed: "You might love these too", short or not
        else if (kwShort > 0)
            close.push(match); // every answer met, but a little short on heat
        else best.push(match); // everything met
    }

    // Best: the smallest fire that's big enough first, since it's closest to the need
    best.sort(
        (a, b) => (a.product.maxOutputKw ?? 0) - (b.product.maxOutputKw ?? 0),
    );

    // Close: the one closest to the need first
    close.sort((a, b) => a.kwShort - b.kwShort);

    // More: fewest misses first, then the ones with enough heat, then the smallest fire
    more.sort(
        (a, b) =>
            a.missCount - b.missCount ||
            a.kwShort - b.kwShort ||
            (a.product.maxOutputKw ?? 0) - (b.product.maxOutputKw ?? 0),
    );

    return {
        kwNeeded: kwNeededRoundedUp,
        best,
        close,
        more,
        ruleProfile
    };
}

// For relations (lists of objects), which text field to compare with the answer
const RELATION_FIELDS: Record<string, string> = {
    bases: "baseType",
    brands: "brandName",
};

/**
 * Does an answer apply to this fire? Only if the fire meets the question's condition, e.g. "installType is insert".
 * No condition: it applies to every fire. Several values can be given, separated by commas.
 */
/**
 * Would answering the question make a difference among these fires? True if one of its options
 * keeps some of them and not others. E.g. a remote control: shown while wood fires (no remote) and gas fires
 * (remote) are both left; hidden when only wood fires are left, or only gas fires that all have one.
 * Number questions can't be checked this way, so they're always asked.
 */
export function wouldNarrow(products: Product[], question: PropertyQuestion) {
    if (question.inputOption === "number") return true;
    return question.options.some((o) => {
        if (o.filterValue == null || o.filterValue === "") return false; // e.g. "No preference": filters nothing
        const answer: PropertyAnswer = {
            productProperty: question.productField,
            isHardFiltering: !!question.isHardFiltering,
            onlyForField: question.onlyForField ?? null,
            onlyForValue: question.onlyForValue ?? null,
            chosen: [
                {
                    optionId: o.id,
                    compareMethod: o.filterOperator,
                    filterValue: o.filterValue,
                    label: o.label,
                },
            ],
        };
        const kept = products.filter((p) => matches(p, answer)).length;
        return kept > 0 && kept < products.length;
    });
}

function appliesTo(product: Product, answer: PropertyAnswer) {
    if (!answer.onlyForField || !answer.onlyForValue) return true;

    const values = answer.onlyForValue.split(",").map((v) => v.trim().toLowerCase());
    const productValue = (product as Record<string, unknown>)[answer.onlyForField];

    // A relation, e.g. bases: does the fire have one of them?
    if (Array.isArray(productValue)) {
        const field = RELATION_FIELDS[answer.onlyForField];
        return productValue.some((item) => values.includes(String(item[field]).toLowerCase()));
    }
    return values.includes(String(productValue).toLowerCase());
}

/** Does a product match an answer? With several chosen options, matching any one of them is enough. */
function matches(product: Product, answer: PropertyAnswer) {
    // The question doesn't apply to this fire (e.g. the wall width, for a freestanding fire): it passes
    if (!appliesTo(product, answer)) return true;

    const property = answer.productProperty ?? "";
    return answer.chosen.some((c) => matchesOption(product, property, c.compareMethod, c.filterValue));
}

/** Does a product match one chosen option? */
function matchesOption(
    product: Product,
    property: string,
    compareMethod: Operator | null,
    value: string | number | null,
) {
    // The product's value for the property, e.g. product["fuelType"] → "wood"
    const productValue = (product as Record<string, unknown>)[property];

    // A relation, e.g. configurations: [{ configurationType: "Corner" }, { configurationType: "Single sided" }]
    // "equals" means the product has it, "not equals" means it doesn't
    if (Array.isArray(productValue)) {
        const field = RELATION_FIELDS[property];
        const hasIt = productValue.some(
            (item) => String(item[field]) === String(value),
        );
        return compareMethod === "not equals" ? !hasIt : hasIt;
    }

    switch (compareMethod) {
        case "less or equal":
            return (
                productValue != null && Number(productValue) <= Number(value)
            );
        case "greater or equal":
            return (
                productValue != null && Number(productValue) >= Number(value)
            );
        case "not equals":
            return String(productValue) !== String(value);
        default: // "equals", or no operator
            return String(productValue) === String(value);
    }
}

/** Does a wood fire meet the rule? */
function meetsRule(product: Product, rule: RuleProfile, ulebRequired: boolean) {
    // Efficiency too low?
    if (rule.minEffPct != null && (product.efficiencyPct ?? 0) < rule.minEffPct)
        return false;

    // The rule needs an ultra-low-emission burner, and this isn't one?
    // (ulebRequired is rule.requireUleb, unless replacing an LEB lifts it)
    if (ulebRequired && !product.uleb) return false;

    // Emissions too high? Inserts with a wetback can have a softer limit (Hastings)
    const softerLimit =
        rule.wetbackMaxGkg != null &&
        product.wetback &&
        product.installType === "insert";
    const maxGkg = softerLimit ? rule.wetbackMaxGkg : rule.maxGkg;
    if (
        maxGkg != null &&
        (product.emissionsGkg == null || product.emissionsGkg > maxGkg)
    )
        return false;

    return true;
}
