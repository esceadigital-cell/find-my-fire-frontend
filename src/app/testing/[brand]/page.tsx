import { notFound } from "next/navigation";
import FireFinderPage from "@/components/fireFinderPage/FireFinderPage";
import {
    getBrands,
    getHeatDemandQuestions,
    getProducts,
    getQuestionCategories,
} from "@/lib/api";

// /testing/stoke etc.: the same as the brand's own page, but nothing is logged
export default async function TestingBrandPage(props: {
    params: Promise<{ brand: string }>;
}) {
    const { brand: slug } = await props.params;

    const brands = await getBrands();
    const brand = brands.find((b) => b.slug === slug);
    if (!brand) notFound(); // e.g. /testing/abc

    const products = await getProducts(brand.slug);
    const questionCategories = await getQuestionCategories();
    const heatDemandQuestions = await getHeatDemandQuestions();

    return (
        <FireFinderPage
            products={products}
            questionCategories={questionCategories}
            brand={brand}
            heatDemandQuestions={heatDemandQuestions}
            noLog
        />
    );
}
