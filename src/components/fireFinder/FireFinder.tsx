"use client";

import styles from "./FireFinder.module.scss";
import {
    Brand,
    CurrentBurner,
    HeatingAnswers,
    HeatingQuestion,
    InstalledAfterYear,
    LocationData,
    Product,
    PropertyAnswers,
    PropertyQuestion,
    QuestionCategory,
} from "@/types";
import {
    useCallback,
    useDeferredValue,
    useEffect,
    useMemo,
    useRef,
    useState,
} from "react";
import { flushSync } from "react-dom";
import SideBar from "../SideBar/SideBar";
import Results from "../results/Results";
import Reminder, { stepList } from "../reminder/Reminder";
import {
    caresAboutReplacement,
    filterFires,
    pickRuleProfile,
    showResult,
    wouldNarrow,
} from "@/lib/filterFires";
import { buildReport, downloadReport } from "@/lib/report";
import { ruleName } from "@/lib/display";
import { firesAtStep, stepsWithUnanswered } from "@/lib/progress";
import { buildLogSnapshot, setLogSnapshot, startLogging } from "@/lib/log";

interface FireFinderProps {
    products: Product[];
    questionCategories: QuestionCategory[];
    /** Added: the brand on a brand's own page (e.g. Stoke), or undefined on the main page */
    brand?: Brand;
    heatDemandQuestions: HeatingQuestion[];
    /** On /testing: nothing is logged */
    noLog?: boolean;
}

export default function FireFinder(props: FireFinderProps) {
    const [locationData, setLocationData] = useState<LocationData | null>(null);
    const [m2ToHeat, setM2ToHeat] = useState<number | null>(null);
    // How much of the room the fire is to heat, 0–100 %. Starts at 100 (the fire is the main heat source)
    const [heatShare, setHeatShare] = useState<number>(100);
    const [heatingAnswers, setHeatingAnswers] = useState<HeatingAnswers>({});
    const [propertyAnswers, setPropertyAnswers] = useState<PropertyAnswers>({});
    const [propertyOver2Hectares, setPropertyOver2Hectares] = useState<
        boolean | null
    >(false);
    const [replacingExistingWoodBurner, setReplacingExistingWoodBurner] =
        useState<boolean | null>(null);
    // Only asked when the rule cares (Nelson): the kind of wood burner being replaced, and if it's from after the rule's year
    const [currentBurner, setCurrentBurner] = useState<CurrentBurner | null>(null);
    const [currentBurnerAfterYear, setCurrentBurnerAfterYear] =
        useState<InstalledAfterYear | null>(null);

    // The rule dialog: opened from "What your home needs" (Results) or under the map in step 1 (SideBar)
    const [ruleOpen, setRuleOpen] = useState(false);

    const allProducts = props.products;
    console.log("All products: ", allProducts);

    function updateLocationData(data: LocationData | null) {
        setLocationData(data);
    }
    function updateHeatingAnswers(answers: HeatingAnswers) {
        setHeatingAnswers((prev) => ({
            ...prev,
            ...answers,
        }));
    }
    function updatePropertyAnswers(answers: PropertyAnswers) {
        setPropertyAnswers((prev) => ({
            ...prev,
            ...answers,
        }));
    }

    function removeAnswers(questionIds: string[]) {
        setHeatingAnswers((prev) => {
            const next = { ...prev };
            for (const id of questionIds) delete next[id];
            return next;
        });
        setPropertyAnswers((prev) => {
            const next = { ...prev };
            for (const id of questionIds) delete next[id];
            return next;
        });
    }

    // The answers the results are worked out from: deferred copies, so a pressed answer button turns black
    // straight away and the (heavier) filtering and results follow a moment later. Same results, just not blocking.
    const deferredHeating = useDeferredValue(heatingAnswers);
    const deferredProperty = useDeferredValue(propertyAnswers);
    const deferredM2 = useDeferredValue(m2ToHeat);
    const deferredShare = useDeferredValue(heatShare);

    // Recalculated whenever an answer, the location or the products change
    const rawResult = useMemo(
        () =>
            filterFires({
                products: props.products,
                country: locationData?.country ?? null,
                m2ToHeat: deferredM2,
                heatShare: deferredShare,
                climateZone: locationData?.climateZone ?? null,
                airShedRule: locationData?.airShedRule ?? null,
                regionRule: locationData?.regionRule ?? null,
                propertyOver2Hectares,
                replacingExistingWoodBurner,
                currentBurner,
                currentBurnerAfterYear,
                heatingAnswers: deferredHeating,
                propertyAnswers: deferredProperty,
            }),
        [
            props.products,
            locationData,
            deferredM2,
            deferredShare,
            propertyOver2Hectares,
            replacingExistingWoodBurner,
            currentBurner,
            currentBurnerAfterYear,
            deferredHeating,
            deferredProperty,
        ],
    );
    // What's shown: fires moved up into "Best for your home" when it's empty (see showResult).
    // The usage log keeps the raw lists.
    const result = useMemo(() => showResult(rawResult), [rawResult]);

    // The categories without the step 2 questions (those are asked in step 2, not in a category),
    // and without property questions that don't apply in the chosen country.
    // A category left with no questions is left out, so there's no empty step.
    const country = locationData?.country ?? null;

    const questionCategories = useMemo(() => {
        // Does a question apply in the chosen country? No markets: everywhere
        const inCountry = (q: PropertyQuestion) =>
            !q.markets?.length ||
            !country ||
            q.markets.some((m) => m.code === country);

        return props.questionCategories
            .map((c) => ({
                ...c,
                heatingQuestions: c.heatingQuestions.filter(
                    (q) => q.isDependingOnHeatDemand !== true,
                ),
                propertyQuestions: c.propertyQuestions
                    .filter(inCountry)
                    .map((q) => ({
                        ...q,
                        followUps: q.followUps?.filter(inCountry).map((f) => ({
                            ...f,
                            followUps: f.followUps?.filter(inCountry),
                        })),
                    })),
            }))
            .filter(
                (c) =>
                    c.heatingQuestions.length + c.propertyQuestions.length > 0,
            );
    }, [props.questionCategories, country]);

    // A new country: answers to questions that don't apply there any more are removed
    useEffect(() => {
        const ids = (q: PropertyQuestion): string[] => [
            q.documentId,
            ...(q.followUps ?? []).flatMap(ids),
        ];
        const visible = new Set(
            questionCategories.flatMap((c) => c.propertyQuestions.flatMap(ids)),
        );
        const hidden = Object.keys(propertyAnswers).filter(
            (id) => !visible.has(id),
        );
        if (hidden.length) removeAnswers(hidden);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [country]);

    // ---------- Questions that only count if they make a difference (onlyIfItNarrows) ----------
    // For each such question: the fires left after every *other* answer (its own answer is left out, so it
    // isn't greyed by answering it). If its options can't tell those fires apart, and it hasn't been answered,
    // it's greyed out: it can't be answered and doesn't count as missing. An answered question always stays active.
    const inactiveIds = useMemo(() => {
        const ids: string[] = [];
        const all = (q: PropertyQuestion): PropertyQuestion[] => [
            q,
            ...(q.followUps ?? []).flatMap(all),
        ];
        const flagged = questionCategories
            .flatMap((c) => c.propertyQuestions.flatMap(all))
            .filter(
                (q) =>
                    q.onlyIfItNarrows &&
                    !deferredProperty[q.documentId]?.chosen.length,
            );
        for (const q of flagged) {
            const others = { ...deferredProperty };
            delete others[q.documentId];
            const left = filterFires({
                products: props.products,
                country: locationData?.country ?? null,
                m2ToHeat: deferredM2,
                heatShare: deferredShare,
                climateZone: locationData?.climateZone ?? null,
                airShedRule: locationData?.airShedRule ?? null,
                regionRule: locationData?.regionRule ?? null,
                propertyOver2Hectares,
                replacingExistingWoodBurner,
                currentBurner,
                currentBurnerAfterYear,
                heatingAnswers: deferredHeating,
                propertyAnswers: others,
            });
            const fires = [...left.best, ...left.close, ...left.more].map(
                (m) => m.product,
            );
            if (!wouldNarrow(fires, q)) ids.push(q.documentId);
        }
        return ids;
    }, [
        questionCategories,
        props.products,
        locationData,
        deferredM2,
        deferredShare,
        propertyOver2Hectares,
        replacingExistingWoodBurner,
        currentBurner,
        currentBurnerAfterYear,
        deferredHeating,
        deferredProperty,
    ]);

    // Focus rings only show when the keyboard is used, not on every click
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Tab") document.documentElement.classList.add("kb");
        };
        const onPointer = () => document.documentElement.classList.remove("kb");
        document.addEventListener("keydown", onKey);
        document.addEventListener("pointerdown", onPointer);
        return () => {
            document.removeEventListener("keydown", onKey);
            document.removeEventListener("pointerdown", onPointer);
        };
    }, []);

    // ---------- When the fires show ----------
    // From the first preference category on (or step 3 if there are none), once there's a heat need.
    // Once they've shown, they stay, also when the user goes back to an earlier step.

    const [step, setStep] = useState(1);
    const [furthestStep, setFurthestStep] = useState(1);
    // "See your fires" was pressed (it only goes through once every required step is answered)
    const [seenFires, setSeenFires] = useState(false);
    const onStepChange = useCallback((s: number) => {
        setStep(s);
        setFurthestStep((prev) => Math.max(prev, s));
    }, []);

    const firesAt = firesAtStep(questionCategories);
    const showFires =
        result.kwNeeded !== null && (furthestStep >= firesAt || seenFires);

    // ---------- Usage log ----------
    // The visit is sent once, when the user leaves (see lib/log.ts). Until then, keep the latest
    // answers and lists, but only once the fires are shown: a visit that never gets there isn't logged.
    // On /testing (noLog), nothing is logged at all.
    useEffect(() => (props.noLog ? undefined : startLogging()), [props.noLog]);
    useEffect(() => {
        if (!showFires || props.noLog) return;
        setLogSnapshot(
            buildLogSnapshot({
                brand: props.brand?.slug,
                location: locationData,
                result: rawResult,
                categories: questionCategories,
                heatDemandQuestions: props.heatDemandQuestions,
                heatingAnswers,
                propertyAnswers,
                m2ToHeat,
                heatShare,
                propertyOver2Hectares,
                replacingExistingWoodBurner,
                currentBurner,
                currentBurnerAfterYear,
            }),
        );
    }, [
        showFires,
        props.noLog,
        rawResult,
        locationData,
        questionCategories,
        props.brand?.slug,
        props.heatDemandQuestions,
        heatingAnswers,
        propertyAnswers,
        m2ToHeat,
        heatShare,
        propertyOver2Hectares,
        replacingExistingWoodBurner,
        currentBurner,
        currentBurnerAfterYear,
    ]);

    // ---------- Phones ----------
    // First pass: the filter is a card under the heading, and the fires stay hidden.
    // "See your N fires" ends it: the filter becomes a pinned bar, and the fires appear.
    // Tapping the bar opens the filter as a full-screen sheet; the page behind it doesn't scroll.
    const [phone, setPhone] = useState(false);
    const [phoneDone, setPhoneDone] = useState(false);
    const [sheetOpen, setSheetOpen] = useState(false);

    useEffect(() => {
        const query = window.matchMedia("(max-width: 699px)");
        const update = () => {
            setPhone(query.matches);
            if (!query.matches) setSheetOpen(false); // widening the window closes the sheet
        };
        update();
        query.addEventListener("change", update);
        return () => query.removeEventListener("change", update);
    }, []);

    useEffect(() => {
        document.documentElement.classList.toggle("sheet-open", sheetOpen);
    }, [sheetOpen]);

    // ---------- The reminder: "Answer steps 2, 3 and 4 to get better recommendations" ----------
    // Shown the first time a fire is opened (or ticked for comparing, not on phones) while questions are missing.
    // Shown once, and again only after the step in the filter has changed. It never blocks the click.

    const [reminder, setReminder] = useState<number[] | null>(null); // the steps it lists, or null when not showing
    const [reminded, setReminded] = useState(false);
    const [remindCount, setRemindCount] = useState(0); // tells SideBar to mark every unfinished step
    const [closeProduct, setCloseProduct] = useState(0); // tells Results to close the product pop-up
    const [stepRequest, setStepRequest] = useState<{
        step: number;
        count: number;
    } | null>(null);
    const rattle = useRef(0);

    useEffect(() => setReminded(false), [step]); // a new step: it may show once more

    function maybeRemind(what: "open" | "compare") {
        const phone = window.matchMedia("(max-width: 699px)").matches;
        if (reminded || reminder || (what === "compare" && phone)) return;
        const left = stepsWithUnanswered({
            location: locationData,
            m2ToHeat,
            propertyOver2Hectares,
            replacingExistingWoodBurner,
            heatingAnswers,
            propertyAnswers,
            inactiveIds,
            questionCategories: questionCategories,
            heatShare,
            heatDemandQuestions: props.heatDemandQuestions,
        });
        if (!left.length) return;
        setReminded(true);
        setReminder(left);
        setRemindCount((c) => c + 1);

        // Desktop: the filter rattles right after the reminder's shake, unless it was clicked first
        if (
            !phone &&
            !window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ) {
            window.clearTimeout(rattle.current);
            rattle.current = window.setTimeout(() => {
                document
                    .querySelector("aside[data-filters]")
                    ?.animate(
                        [
                            { transform: "translateX(0)" },
                            { transform: "translateX(-5px) rotate(-0.4deg)" },
                            { transform: "translateX(5px) rotate(0.4deg)" },
                            { transform: "translateX(-3px)" },
                            { transform: "translateX(0)" },
                        ],
                        { duration: 450, easing: "ease-out" },
                    );
            }, 1800);
        }
    }

    /** Clicking the reminder: the pop-up closes, and the filter opens on the first step with missing answers */
    function openFirstMissing() {
        if (!reminder) return;
        window.clearTimeout(rattle.current);
        setCloseProduct((c) => c + 1);
        railTo(false);
        if (phone && phoneDone) setSheetOpen(true); // phones: tapping it opens the filter
        setStepRequest((prev) => ({
            step: reminder[0],
            count: (prev?.count ?? 0) + 1,
        }));
    }

    // Phones: after the reminder, the bar keeps saying which steps are left, until they're answered
    const left =
        remindCount > 0
            ? stepsWithUnanswered({
                location: locationData,
                m2ToHeat,
                propertyOver2Hectares,
                replacingExistingWoodBurner,
                heatingAnswers,
                propertyAnswers,
                inactiveIds,
                questionCategories: questionCategories,
                heatShare,
                heatDemandQuestions: props.heatDemandQuestions,
            })
            : [];
    const barNote = left.length
        ? `Answer ${stepList(left)} for better recommendations`
        : null;

    // ---------- The collapsed filter (tablet and desktop) ----------
    // "See your N fires" shrinks the filter to a narrow column with the steps; the results get wider.
    // It never collapses by itself. Clicking a step (or the filter icon) opens it there again.
    const [rail, setRail] = useState(false);
    // Once the filter has been collapsed, it can be minimised again from its header
    const [railSeen, setRailSeen] = useState(false);
    useEffect(() => {
        document.body.classList.toggle("rail", rail);
    }, [rail]);

    /**
     * Collapses or opens the filter, animated like the mockup:
     * - a copy of the old box moves and resizes to where the new one is (450 ms), its content fading out,
     *   and the new box's content fades in as it lands
     * - the results move and widen at the same time, so the cards just get wider (no scaling)
     * The heading's height (--intro-h) is frozen while collapsed, so nothing moves up afterwards.
     */
    function railTo(next: boolean) {
        if (next === rail) return;
        if (next) setRailSeen(true);
        const box = document.querySelector<HTMLElement>("aside[data-filters]");
        const results = document.querySelector<HTMLElement>(
            'section[aria-label="Recommended fires"]',
        );
        const intro = document.querySelector<HTMLElement>("[data-intro]");
        const reduced = window.matchMedia(
            "(prefers-reduced-motion: reduce)",
        ).matches;
        if (!box || !results || reduced) {
            if (next && intro) settleIntroHeight(intro);
            document.body.classList.toggle("rail", next);
            setRail(next);
            return;
        }

        const DUR = 450;
        const EASE = "cubic-bezier(.65,0,.35,1)"; // starts and ends gently, as in the mockup
        const b0 = box.getBoundingClientRect();
        const r0 = results.getBoundingClientRect();

        // The copy of the old box, fixed exactly where it is now
        const ghost = box.cloneNode(true) as HTMLElement;
        ghost.removeAttribute("data-filters");
        ghost.setAttribute("aria-hidden", "true");
        Object.assign(ghost.style, {
            position: "fixed",
            left: `${b0.left}px`,
            top: `${b0.top}px`,
            width: `${b0.width}px`,
            height: `${b0.height}px`,
            margin: "0",
            zIndex: "50",
            pointerEvents: "none",
            overflow: "hidden",
        });
        document.body.appendChild(ghost);

        // Switch now, so the new layout can be measured
        document.body.classList.add("rail-anim"); // no transitions on the heading while it moves
        document.body.classList.toggle("rail", next);
        if (!next && intro) {
            // opening: the heading's height is synced straight away, so nothing jumps
            document.documentElement.style.setProperty(
                "--intro-h",
                `${intro.offsetHeight}px`,
            );
        }
        if (next && intro) settleIntroHeight(intro);
        flushSync(() => setRail(next));

        const box1 = document.querySelector<HTMLElement>("aside[data-filters]");
        const b1 = box1?.getBoundingClientRect() ?? b0;
        const r1 = results.getBoundingClientRect();

        const from = {
            left: `${b0.left}px`,
            top: `${b0.top}px`,
            width: `${b0.width}px`,
            height: `${b0.height}px`,
        };
        const to = {
            left: `${b1.left}px`,
            top: `${b1.top}px`,
            width: `${b1.width}px`,
            height: `${b1.height}px`,
        };
        ghost.animate([from, to], {
            duration: DUR,
            easing: EASE,
            fill: "forwards",
        });
        [...ghost.children].forEach((child) =>
            (child as HTMLElement).animate([{ opacity: 1 }, { opacity: 0 }], {
                duration: DUR * 0.5,
                easing: "ease",
                fill: "forwards",
            }),
        );
        box1?.animate(
            [{ opacity: 0 }, { opacity: 0, offset: 0.75 }, { opacity: 1 }],
            {
                duration: DUR + 150,
                easing: "ease",
            },
        );

        // The results: move and widen together
        results.animate(
            [
                {
                    transform: `translateX(${r0.left - r1.left}px)`,
                    width: `${r0.width}px`,
                },
                { transform: "none", width: `${r1.width}px` },
            ],
            { duration: DUR, easing: EASE },
        );

        // Opening: the heading fades in after the results have moved
        if (!next && intro) {
            intro.animate(
                [{ opacity: 0 }, { opacity: 0, offset: 0.6 }, { opacity: 1 }],
                { duration: DUR + 250 },
            );
        }

        window.setTimeout(() => {
            ghost.remove();
            document.body.classList.remove("rail-anim");
        }, DUR + 20);
    }

    function openRail(target: number) {
        railTo(false);
        setStepRequest((prev) => ({
            step: target,
            count: (prev?.count ?? 0) + 1,
        }));
    }

    const stepTitles = [
        "Location",
        "The room",
        ...questionCategories.map((c) => c.name),
    ];

    // "Download my recommendations": the answers on screen and the fires, as one HTML file
    function saveRecommendations(texts: {
        closeText: string;
        moreText: string;
        closestText: string;
    }) {
        const rule = pickRuleProfile(
            locationData?.airShedRule ?? null,
            locationData?.regionRule ?? null,
            propertyOver2Hectares,
        );
        downloadReport(
            buildReport({
                location: locationData,
                result,
                stepTitles,
                categories: questionCategories,
                heatDemandQuestions: props.heatDemandQuestions,
                heatingAnswers,
                propertyAnswers,
                m2ToHeat,
                heatShare,
                propertyOver2Hectares,
                askedPropertySize: country === "NZ",
                replacingExistingWoodBurner,
                askedReplacing: caresAboutReplacement(rule),
                currentBurner,
                currentBurnerAfterYear,
                yearAsked: rule?.replacedInstalledAfter ?? null,
                ...texts,
            }),
        );
    }

    return (
        <div
            className={[
                styles.wrapper,
                rail && styles.rail,
                phone && !phoneDone && styles.firstPass,
            ]
                .filter(Boolean)
                .join(" ")}
        >
            <SideBar
                questionCategories={questionCategories}
                updateLocationData={updateLocationData}
                updateHeatingAnswers={updateHeatingAnswers}
                updatePropertyAnswers={updatePropertyAnswers}
                setM2ToHeat={setM2ToHeat}
                location={locationData}
                m2ToHeat={m2ToHeat}
                heatingAnswers={heatingAnswers}
                propertyAnswers={propertyAnswers}
                inactiveIds={inactiveIds}
                setPropertyOver2Hectares={setPropertyOver2Hectares}
                setReplacingExistingWoodBurner={setReplacingExistingWoodBurner}
                propertyOver2Hectares={propertyOver2Hectares}
                replacingExistingWoodBurner={replacingExistingWoodBurner}
                currentBurner={currentBurner}
                setCurrentBurner={setCurrentBurner}
                currentBurnerAfterYear={currentBurnerAfterYear}
                setCurrentBurnerAfterYear={setCurrentBurnerAfterYear}
                ruleName={ruleName(result.ruleProfile, locationData)}
                onOpenRule={() => setRuleOpen(true)}
                removeAnswers={removeAnswers}
                showingFires={showFires}
                bestCount={result.best.length}
                moreCount={result.more.length}
                firesAtStep={firesAt}
                onStepChange={onStepChange}
                stepRequest={stepRequest}
                todoSteps={[]}
                remindCount={remindCount}
                closeCount={result.close.length}
                rail={rail}
                canCollapse={railSeen}
                onCollapse={() => railTo(true)}
                onOpenRail={openRail}
                onSeeFires={() => {
                    setSeenFires(true);
                    if (phone) {
                        // Phones: the first pass is over. The filter becomes the pinned bar, and the fires appear
                        setPhoneDone(true);
                        setSheetOpen(false);
                        window.scrollTo({ top: 0, behavior: "smooth" });
                    } else {
                        railTo(true); // tablet and desktop: the filter collapses, and the results get wider
                    }
                }}
                phoneDone={phone && phoneDone}
                sheetOpen={sheetOpen}
                onOpenSheet={() => setSheetOpen(true)}
                onCloseSheet={() => setSheetOpen(false)}
                barNote={barNote}
                fuels={[
                    ...new Set(
                        [...result.best, ...result.close, ...result.more].map(
                            (m) => m.product.fuelType,
                        ),
                    ),
                ]}
                heatShare={heatShare}
                setHeatShare={setHeatShare}
                heatDemandQuestions={props.heatDemandQuestions}
            />

            <Results
                result={result}
                location={locationData}
                m2ToHeat={m2ToHeat}
                showFires={showFires && (!phone || phoneDone)}
                firesAt={{
                    step: firesAt,
                    title: stepTitles[firesAt - 1] ?? "",
                }}
                brand={props.brand}
                onBeforeOpen={maybeRemind}
                closeProduct={closeProduct}
                ruleOpen={ruleOpen}
                onRuleOpen={setRuleOpen}
                onDownload={saveRecommendations}
            />

            {reminder && (
                <Reminder
                    steps={reminder}
                    onClick={openFirstMissing}
                    onDone={() => setReminder(null)}
                />
            )}
        </div>
    );
}

/**
 * Collapsing: the heading shrinks the first time the fires load (body.compact), at the same moment as the
 * first collapse. Go under its final height straight away, so the column ends in the same spot as every
 * later minimise (it was ~44 px lower, because --intro-h was the old, tall height and is frozen while collapsed).
 */
function settleIntroHeight(intro: HTMLElement) {
    const phone = window.matchMedia("(max-width: 699px)").matches;
    // the same class Results adds when the fires first load: it then finds it set and skips
    if (!phone) document.body.classList.add("compact");
    document.documentElement.style.setProperty(
        "--intro-h",
        `${finalIntroHeight(intro)}px`,
    );
}

/** The heading's height once its transition has finished, with the filter open: measured on a hidden copy */
function finalIntroHeight(intro: HTMLElement) {
    const body = document.body;
    const railed = body.classList.contains("rail");
    body.classList.remove("rail");
    const copy = intro.cloneNode(true) as HTMLElement;
    copy.removeAttribute("data-intro");
    copy.setAttribute("aria-hidden", "true");
    copy.style.visibility = "hidden";
    copy.style.transition = "none"; // a new element starts at its final size anyway; this makes sure
    intro.after(copy);
    const height = copy.offsetHeight;
    copy.remove();
    if (railed) body.classList.add("rail");
    return height;
}
