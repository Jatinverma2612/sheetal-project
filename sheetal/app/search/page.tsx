import { Metadata } from "next";
import { redirect } from "next/navigation";
import Footer from "../components/Footer";
import ProductListClient from "../product-list/ProductListClient";
import { getSeoSettings } from "../services/seoSettingsService";

export const dynamic = "force-dynamic";

interface SearchPageProps {
  searchParams: Promise<{ search?: string | string[]; q?: string | string[] }>;
}

const extractSearchQuery = (val?: string | string[]): string => {
  const raw = Array.isArray(val) ? val[0] : val;
  return typeof raw === "string" ? raw.trim() : "";
};

export async function generateMetadata({
  searchParams,
}: SearchPageProps): Promise<Metadata> {
  try {
    const [resolved, seoSettings] = await Promise.all([
      searchParams,
      getSeoSettings().catch(() => null),
    ]);
    const query =
      extractSearchQuery(resolved?.search) || extractSearchQuery(resolved?.q);
    const websiteName = seoSettings?.websiteName || "Studio By Sheetal";

    return {
      title: query
        ? `Search Results for "${query}" | ${websiteName}`
        : `Search | ${websiteName}`,
      description: query
        ? `Browse products matching "${query}" at ${websiteName}.`
        : `Search luxury ethnic wear and collections at ${websiteName}.`,
      robots: {
        index: false,
        follow: true,
      },
    };
  } catch {
    return {
      title: "Search | Studio By Sheetal",
      robots: {
        index: false,
        follow: true,
      },
    };
  }
}

const SearchPage = async ({ searchParams }: SearchPageProps) => {
  const resolved = await searchParams;
  const query =
    extractSearchQuery(resolved?.search) || extractSearchQuery(resolved?.q);

  if (!query) {
    redirect("/");
  }

  return (
    <>
      <ProductListClient />
      <Footer />
    </>
  );
};

export default SearchPage;
