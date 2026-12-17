"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./Results.module.scss";
import { Match, ShownResult } from "@/lib/filterFires";
import { Brand, LocationData, Product, ProductLink } from "@/types";
import { LINKS } from "@/lib/links";
import { DISCLAIMER } from "@/lib/tips";
import ResultGrid from "../resultGrid/ResultGrid";
import NeedsSummary from "../needsSummary/NeedsSummary";
import Skeleton from "../skeleton/Skeleton";
import NextSteps from "../nextSteps/NextSteps";
import CompareBar from "../compareBar/CompareBar";
import CompareDialog from "../compareDialog/CompareDialog";
import RuleDialog from "../ruleDialog/RuleDialog";
import ProductLinksDialog from "../productLinksDialog/ProductLinksDialog";
import { logClick } from "@/lib/log";
import { useStableCallback } from "@/lib/useStableCallback";

interface ResultsProps {
    result: ShownResult;
    location: LocationData | null;
    m2ToHeat: number | null;
    /** show the fires (from the first preference step on, once there's a heat need) */
    showFires: boolean;
    /** the step where the fires start showing, for the text before then */
    firesAt: { step: number; title: string };
    /** the rule dialog: open from "What your home needs" or from the line under the map in step 1 */
    ruleOpen: boolean;
    onRuleOpen: (open: boolean) => void;
    /** "Download my recommendations": gets the section texts, so the file says the same as the screen */
    onDownload: (texts: { closeText: string; moreText: string; closestText: string }) => void;
    /** the brand on a brand's own page; its links are used, and "Find a retailer" goes to its site */
    brand?: Brand;
    /** called when a fire is opened or ticked: may show the reminder (it never blocks the click) */
    onBeforeOpen: (what: "open" | "compare") => void;
    /** goes up when the product pop-up should close (the reminder was clicked) */
    closeProduct: number;
}

const MAX_COMPARE = 3;
const EASE = "cubic-bezier(.2,.8,.2,1)";

const isPhone = () => window.matchMedia("(max-width: 699px)").matches;
const reducedMotion = () =>
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Everything on the right: what the home needs, the fires, next steps, compare and the pop-ups.
 * It only shows what filterFires has worked out; it doesn't change any answers.
 *
 * The first time the fires show, they "arrive":
 *   loading (1.3 s): the intro and the needs strip shrink, placeholders shimmer
 *   reveal  (1.7 s): the fires fade and rise in one by one
 *   done:            no more animation, also when the answers change later
 */
export default function Results(props: ResultsProps) {
    console.log("Result: ", props.result);

    const root = useRef<HTMLElement>(null);
    const ready = props.showFires;

    const [phase, setPhase] = useState<"idle" | "loading" | "reveal" | "done">(
        "idle",
    );
    const [needsCompact, setNeedsCompact] = useState(false);
    const [compareIds, setCompareIds] = useState<string[]>([]);
    const [compareMessage, setCompareMessage] = useState("");
    const [compareOpen, setCompareOpen] = useState(false);
    const [linksFor, setLinksFor] = useState<{
        product: Product;
        links: ProductLink[];
    } | null>(null);

    // Phones get the sliders (until the phone layout comes in part 4); tablet and desktop get grids
    const [phone, setPhone] = useState(false);
    useEffect(() => {
        const query = window.matchMedia("(max-width: 699px)");
        const update = () => setPhone(query.matches);
        update();
        query.addEventListener("change", update);
        return () => query.removeEventListener("change", update);
    }, []);

    // ---------- The first load ----------

    useEffect(() => {
        if (!ready) {
            setPhase("idle");
            return;
        }
        if (phase !== "idle") return;

        setPhase("loading");
        if (!isPhone()) {
            requestAnimationFrame(() => {
                shrinkIntro();
                setNeedsCompact(true);
            });
        }
        const toReveal = window.setTimeout(() => setPhase("reveal"), 1300);
        const toDone = window.setTimeout(() => setPhase("done"), 1300 + 1700);
        return () => {
            window.clearTimeout(toReveal);
            window.clearTimeout(toDone);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ready]);

    // Shrinks the intro into the top of the filter column (body.compact), once.
    // The filter box moves down by the intro's new height, and the results slide up into place.
    function shrinkIntro() {
        const el = root.current;
        if (!el || document.body.classList.contains("compact") || isPhone())
            return;
        const before = el.getBoundingClientRect().top;
        document.body.classList.add("compact");
        const after = el.getBoundingClientRect().top;
        if (!reducedMotion() && before !== after) {
            el.animate(
                [
                    { transform: `translateY(${before - after}px)` },
                    { transform: "none" },
                ],
                {
                    duration: 650,
                    easing: EASE,
                },
            );
        }
    }

    // The intro's height, so the filter box can sit right under the shrunk intro.
    // Measured whenever its size changes, also while it's shrinking and when the window is resized.
    useEffect(() => {
        const intro = document.querySelector<HTMLElement>("[data-intro]");
        if (!intro) return;
        const update = () => {
            // Frozen while the filter is collapsed (and while it animates), so nothing moves up or down
            if (
                document.body.classList.contains("rail") ||
                document.body.classList.contains("rail-anim")
            )
                return;
            document.documentElement.style.setProperty(
                "--intro-h",
                `${intro.offsetHeight}px`,
            );
        };
        const observer = new ResizeObserver(update);
        observer.observe(intro);
        return () => observer.disconnect();
    }, []);

    // ---------- Compare ----------

    const all = [
        ...props.result.best,
        ...props.result.close,
        ...props.result.more,
    ];
    const compared = compareIds
        .map((id) => all.find((m) => m.product.documentId === id))
        .filter((m): m is Match => !!m);

    function toggleCompare(id: string, checked: boolean) {
        props.onBeforeOpen("compare"); // may show the reminder
        if (!checked) {
            setCompareIds(compareIds.filter((x) => x !== id));
            setCompareMessage("");
        } else if (compareIds.length >= MAX_COMPARE) {
            setCompareMessage(
                `You can compare up to ${MAX_COMPARE} fires. Remove one to add another.`,
            );
        } else {
            setCompareIds([...compareIds, id]);
            setCompareMessage("");
        }
    }

    // The same functions on every render, so the (memo'd) grids don't re-render all their cards
    // each time an answer is pressed, only when their fires or the compare list change
    const onOpenProduct = useStableCallback(openProduct);
    const onToggleCompare = useStableCallback(toggleCompare);

    function removeCompare(id: string) {
        const next = compareIds.filter((x) => x !== id);
        setCompareIds(next);
        setCompareMessage("");
        if (next.length < 2) setCompareOpen(false);
    }

    function clearCompare() {
        setCompareIds([]);
        setCompareMessage("");
        setCompareOpen(false);
    }

    // Room for the compare bar at the bottom of the page
    useEffect(() => {
        document.body.classList.toggle("has-cmp", compared.length > 0);
    }, [compared.length]);

    // The reminder was clicked: the pop-up makes way for the filter
    useEffect(() => {
        if (props.closeProduct) setLinksFor(null);
    }, [props.closeProduct]);

    // ---------- Clicking a fire ----------
    // Which links: on a brand's page (e.g. /stoke) that brand's, otherwise the fire's own brand's.
    // One link opens straight away; several (configurations or versions) open the pop-up.

    function openProduct(product: Product) {
        props.onBeforeOpen("open"); // may show the reminder; the pop-up opens either way
        logClick("open", product); // usage log: which fire, and from which list

        const links = product.productLinks ?? [];
        const own = product.manufacturer?.slug;
        let options = links.filter(
            (l) => l.brand?.slug === (props.brand?.slug ?? own),
        );
        // This brand has no page for the fire yet: use the fire's own brand
        if (!options.length)
            options = links.filter((l) => l.brand?.slug === own);
        // No manufacturer set: use whatever links there are
        if (!options.length) options = links;

        // Always the pop-up: one button for one link, a button per version for several
        setLinksFor({ product, links: options });
    }

    // ---------- What to show ----------

    const loading = phase === "loading";
    const rootClass = [styles.results, phase === "reveal" && "reveal"]
        .filter(Boolean)
        .join(" ");

    let content: React.ReactNode;
    if (!ready) {
        content = (
            <div className={styles.gate}>
                <h2>Your fires will appear here</h2>
            </div>
        );
    } else if (loading) {
        content = <Skeleton />;
    } else {
        const kw = props.result.kwNeeded || null; // 0 (just for looks): no heat need to compare with
        const closeText = `Up to 1.1 kW under the ${props.result.kwNeeded} kW you need.`;
        const moreText =
            "They suit your room and the rules, but not all of your preferences.";
        const closestText =
            "None of the fires match all your answers. These come closest.";
        const shared = {
            onOpenProduct,
            compareIds,
            onToggleCompare,
        };
        content = (
            <>
                <>
                    <ResultGrid
                        // a new grid when Best starts or stops showing close fires, so it gets their default sort
                        key={props.result.under ? "best-under" : "best"}
                        phone={phone}
                        matches={props.result.best}
                        kind="top"
                        title="Best for your home"
                        kwNeeded={kw}
                        under={props.result.under}
                        note={props.result.closest ? closestText : undefined}
                        emptyText="No fire meets every requirement yet. Try a different answer in one of the steps."
                        {...shared}
                    />
                    {props.result.close.length > 0 && (
                        <ResultGrid
                            phone={phone}
                            matches={props.result.close}
                            kind="close"
                            title="Close to your heat requirement"
                            explanation={closeText}
                            kwNeeded={kw}
                            {...shared}
                        />
                    )}
                    {props.result.more.length > 0 && (
                        <ResultGrid
                            phone={phone}
                            matches={props.result.more}
                            kind="more"
                            title="You might love these too"
                            explanation={moreText}
                            kwNeeded={kw}
                            {...shared}
                        />
                    )}
                </>
                <NextSteps
                    retailerUrl={props.brand?.retailerUrl ?? undefined}
                    onDownload={() =>
                        props.onDownload({ closeText, moreText, closestText })
                    }
                />
            </>
        );
    }

    return (
        <>
            <section
                ref={root}
                className={rootClass}
                aria-label="Recommended fires"
                aria-live="polite"
            >
                <NeedsSummary
                    result={props.result}
                    location={props.location}
                    m2ToHeat={props.m2ToHeat}
                    showing={ready && !loading}
                    compact={needsCompact}
                    onOpenRule={() => props.onRuleOpen(true)}
                />

                {content}

                <footer className={styles.footer}>
                    {/* its own line: the wrapper takes the full width (68ch on the text keeps it narrow) */}
                    <div className={styles.disclaimerRow}>
                        <p className={styles.disclaimer}>{DISCLAIMER}</p>
                    </div>
                    <span>© {new Date().getFullYear()} Escea</span>
                    <a href={LINKS.privacy} target="_blank" rel="noreferrer">
                        Privacy Policy
                    </a>
                </footer>
            </section>

            {compared.length > 0 && (
                <CompareBar
                    compared={compared}
                    message={compareMessage}
                    onRemove={removeCompare}
                    onClear={clearCompare}
                    onOpen={() => setCompareOpen(true)}
                />
            )}
            {compareOpen && compared.length >= 2 && (
                <CompareDialog
                    compared={compared}
                    result={props.result}
                    m2ToHeat={props.m2ToHeat}
                    ruleProfile={props.result.ruleProfile}
                    onRemove={removeCompare}
                    onClose={() => setCompareOpen(false)}
                />
            )}
            {props.ruleOpen && props.location && (
                <RuleDialog
                    location={props.location}
                    onClose={() => props.onRuleOpen(false)}
                    rule={props.result.ruleProfile}
                />
            )}
            {linksFor && (
                <ProductLinksDialog
                    product={linksFor.product}
                    links={linksFor.links}
                    kwNeeded={props.result.kwNeeded || null}
                    onClose={() => setLinksFor(null)}
                />
            )}
        </>
    );
}
