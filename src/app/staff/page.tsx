import FireFinderPage from "@/components/fireFinderPage/FireFinderPage";
import {
    getHeatDemandQuestions,
    getProducts,
    getQuestionCategories,
} from "@/lib/api";

// /testing: the same as the main page, but nothing is logged
export default async function TestingHome() {
    const allProducts = await getProducts();
    const questionCategories = await getQuestionCategories();
    const heatDemandQuestions = await getHeatDemandQuestions();

    return (
        <FireFinderPage
            products={allProducts}
            questionCategories={questionCategories}
            heatDemandQuestions={heatDemandQuestions}
            noLog
        />
    );
}
