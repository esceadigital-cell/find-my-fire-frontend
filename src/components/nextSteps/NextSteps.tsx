import styles from "./NextSteps.module.scss";
import { logClick } from "@/lib/log";

interface NextStepsProps {
    /** on a brand's own page: its retailer page. Without it, the retailer section isn't shown */
    retailerUrl?: string;
    /** saves the answers and recommended fires as one HTML file (see lib/report.ts) */
    onDownload: () => void;
}

/** Under the fires: Where To Buy (on a brand's page with a retailer link), and download the recommendations. */
export default function NextSteps(props: NextStepsProps) {
    return (
        <div
            className={
                props.retailerUrl
                    ? styles.nextSteps
                    : `${styles.nextSteps} ${styles.single}`
            }
        >
            {props.retailerUrl && (
                <div>
                    <h3>See them in person</h3>
                    <p>Retailers near you with these fires on display.</p>
                    <a
                        className={`${styles.btn} ${styles.solid}`}
                        href={props.retailerUrl}
                        target="_blank"
                        rel="noreferrer"
                        onClick={() => logClick("where to buy")}
                    >
                        Where To Buy
                    </a>
                </div>
            )}
            <div>
                <h3>Save your results</h3>
                <p>
                    Download your answers and recommended fires to share with
                    your builder, architect or a retailer.
                </p>
                <button
                    type="button"
                    className={styles.btn}
                    onClick={props.onDownload}
                >
                    Download my recommendations
                </button>
            </div>
        </div>
    );
}
