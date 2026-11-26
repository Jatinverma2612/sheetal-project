import { NextResponse } from "next/server";
import { fetchAllCategories } from "../services/categoryService";
import { fetchProducts } from "../services/productService";
import { getBlogs } from "../services/blogService";
import { buildProductHref } from "../utils/productRoutes";

export const revalidate = 86400; // Cache sitemap for 24 hours

export async function GET() {
  const siteUrl =
    process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ||
    "https://studiobysheetal.com";

  // Real verified static storefront routes
  const staticRoutes = [
    "",
    "/about-us",
    "/contact-us",
    "/privacy-policy",
    "/terms-and-conditions",
    "/shipping-policy",
    "/return-exchange-policy",
    "/faq",
    "/blog",
  ].map((route) => ({
    url: `${siteUrl}${route}`,
    lastModified: new Date().toISOString(),
    changeFrequency: "weekly",
    priority: route === "" ? "1.0" : "0.7",
  }));

  let allEntries = [...staticRoutes];

  try {
    const [categoriesResult, productsResult, blogsResult] =
      await Promise.allSettled([
        fetchAllCategories(),
        fetchProducts({ limit: 1000 }),
        getBlogs({ limit: 100 }),
      ]);

    const categoryEntries =
      categoriesResult.status === "fulfilled" &&
      Array.isArray(categoriesResult.value)
        ? categoriesResult.value
            .filter(
              (c) => c?.slug && c?.isActive !== false && c?.status !== "Inactive"
            )
            .map((c) => ({
              url: `${siteUrl}/${encodeURIComponent(c.slug)}`,
              lastModified: new Date().toISOString(),
              changeFrequency: "daily",
              priority: "0.8",
            }))
        : [];

    const productEntries =
      productsResult.status === "fulfilled" &&
      productsResult.value?.success &&
      Array.isArray(productsResult.value.products)
        ? productsResult.value.products
            .filter(
              (p) => p?.slug && p?.status === "Active" && p?.isActive !== false
            )
            .map((p) => ({
              url: `${siteUrl}${buildProductHref(p)}`,
              lastModified: (p.createdAt
                ? new Date(p.createdAt)
                : new Date()
              ).toISOString(),
              changeFrequency: "daily",
              priority: "0.9",
            }))
        : [];

    const blogEntries =
      blogsResult.status === "fulfilled" &&
      blogsResult.value?.success &&
      Array.isArray(blogsResult.value.blogs)
        ? blogsResult.value.blogs
            .filter(
              (b) =>
                b?.slug && b?.status === "Active" && b?.isPublished !== false
            )
            .map((b) => ({
              url: `${siteUrl}/blog/${encodeURIComponent(b.slug)}`,
              lastModified: (b.updatedAt
                ? new Date(b.updatedAt)
                : new Date()
              ).toISOString(),
              changeFrequency: "weekly",
              priority: "0.7",
            }))
        : [];

    allEntries = [
      ...staticRoutes,
      ...categoryEntries,
      ...productEntries,
      ...blogEntries,
    ];
  } catch (error) {
    console.error("Sitemap generation fallback (returning static routes):", error);
  }

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${allEntries
  .map(
    (entry) => `  <url>
    <loc>${entry.url}</loc>
    <lastmod>${entry.lastModified}</lastmod>
    <changefreq>${entry.changeFrequency}</changefreq>
    <priority>${entry.priority}</priority>
  </url>`
  )
  .join("\n")}
</urlset>`;

  return new NextResponse(xml, {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=86400, s-maxage=86400",
    },
  });
}
