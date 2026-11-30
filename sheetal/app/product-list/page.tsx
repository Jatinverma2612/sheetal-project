import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

interface ProductListPageProps {
  searchParams: Promise<{ search?: string | string[]; q?: string | string[] }>;
}

const extractSearchQuery = (val?: string | string[]): string => {
  const raw = Array.isArray(val) ? val[0] : val;
  return typeof raw === "string" ? raw.trim() : "";
};

const ProductListPage = async ({ searchParams }: ProductListPageProps) => {
  const resolved = await searchParams;
  const query =
    extractSearchQuery(resolved?.search) || extractSearchQuery(resolved?.q);

  if (query) {
    redirect(`/search?search=${encodeURIComponent(query)}`);
  }

  redirect("/");
};

export default ProductListPage;
