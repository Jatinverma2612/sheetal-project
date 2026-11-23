"use client";
import React, {
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
} from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import WishlistLoginModal from "../../components/WishlistLoginModal";
import StorefrontLoadingShell from "../../components/StorefrontLoadingShell";
import Breadcrumb from "../components/Breadcrumb";
import ProductImageGallery from "./ProductImageGallery";
import ProductInfo from "./ProductInfo";
import ProductTabs from "./ProductTabs";
import ProductReviews, { Review } from "./ProductReviews";
import RelatedProducts from "./RelatedProducts";
import EnquireModal from "./EnquireModal";
import SizeChartModal from "./SizeChartModal";
import {
  fetchProductBySlug,
  fetchProducts,
  Product,
  getProductImageUrl,
  getVariantGalleryUrls,
  ProductVariant,
  incrementProductView,
  fetchProductReviews,
} from "../../services/productService";
import { SizeChartData } from "../../services/sizeChartService";
import { getApiImageUrl } from "../../services/api";
import {
  isAuthenticated,
  logout,
  isTokenExpired,
} from "../../services/authService";
import { useWishlist } from "../../hooks/useWishlist";
import { useCart } from "../../hooks/useCart";
import { redirectToLogin } from "../../utils/authRedirect";
import { ORDER_CONFIRMED_EVENT } from "../../hooks/shopEvents";
import { buildProductReviewsHref } from "../../utils/productRoutes";
import toast from "react-hot-toast";
import useSWR from "swr";
import { getSettings, getEnquiryImageUrl } from "../../services/settingsService";
import { canonicalizeSizeName } from "../../utils/sizeUtils";
import { getProductDisplayPrice } from "../../utils/productPricing";

const DEFAULT_FALLBACK_SIZE_CHART: SizeChartData = {
  _id: "default-fallback-size-chart",
  name: "Standard Size Chart",
  headers: ["Size", "Bust", "Waist", "Hip", "Length"],
  table: [
    { cells: ["XS", "32", "26", "36", "44"] },
    { cells: ["S", "34", "28", "38", "44"] },
    { cells: ["M", "36", "30", "40", "45"] },
    { cells: ["L", "38", "32", "42", "45"] },
    { cells: ["XL", "40", "34", "44", "46"] },
    { cells: ["XXL", "42", "36", "46", "46"] },
    { cells: ["3XL", "44", "38", "48", "46"] },
  ],
  howToMeasureImage: "/assets/Apparel-Illustration.svg",
  unit: "in",
};

const getStockLimitMessage = (count: number) =>
  `This item only has ${count} left.`;

interface ColorOption {
  name: string;
  image: string;
}

interface SizeOption {
  name: string;
  available: boolean;
  left: number;
}

interface ProductInfoData {
  title: string;
  rating: number;
  productCode: string;
  mainDescription: string;
  price?: number;
  originalPrice?: number;
  discount?: string;
  selectedPrice: number;
  selectedOriginalPrice: number;
  selectedDiscount: string;
  description: string;
  colors: ColorOption[];
  allSizes: SizeOption[];
  colorToAvailableSizesMap: { [key: string]: string[] };
  specifications: { key: string; value: string }[];
}

interface RelatedProduct {
  id: string;
  name: string;
  image: string;
  hoverImage: string;
  price: number;
  mrp: number;
  discount: string;
  soldOut: boolean;
  rating: number;
}

// ─── Price helpers ────────────────────────────────────────────────────────────

/**
 * A discount exists when discountPrice is defined and is less than price.
 */
function sizeHasDiscount(size: {
  price: number;
  discountPrice?: number | null;
}): boolean {
  return (
    size.discountPrice !== undefined &&
    size.discountPrice !== null &&
    !isNaN(Number(size.discountPrice)) &&
    Number(size.discountPrice) < Number(size.price)
  );
}

/**
 * Effective selling price:
 * - Has discount → discountPrice
 * - No discount  → price
 */
function getEffectivePrice(size: {
  price: number;
  discountPrice?: number | null;
}): number {
  return sizeHasDiscount(size) ? Number(size.discountPrice) : Number(size.price);
}

// ─────────────────────────────────────────────────────────────────────────────

const ProductDetailClient = ({ slug }: { slug: string }) => {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { addToCart } = useCart();

  const [product, setProduct] = useState<Product | null>(null);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [similarProducts, setSimilarProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedImage, setSelectedImage] = useState("");
  const [selectedSize, setSelectedSize] = useState("");
  const [selectedColor, setSelectedColor] = useState("");
  const [selectedVariantData, setSelectedVariantData] =
    useState<ProductVariant | null>(null);
  const [selectedSizeObject, setSelectedSizeObject] = useState<
    ProductVariant["sizes"][number] | null
  >(null);
  const [quantity, setQuantity] = useState(1);
  const [activeTab, setActiveTab] = useState("description");
  const [enquireModalOpen, setEnquireModalOpen] = useState(false);
  const [sizeChartOpen, setSizeChartOpen] = useState(false);
  const [sizeChartData, setSizeChartData] = useState<SizeChartData | null>(
    null,
  );
  const [pincode, setPincode] = useState("");
  const [pincodeMessage, setPincodeCheckMessage] = useState("");
  const hasIncrementedViewRef = useRef(false);
  const selectedColorRef = useRef("");
  const selectedSizeRef = useRef("");

  const {
    isProductInWishlist,
    toggleProductInWishlist,
    isLoginModalOpen,
    closeLoginModal,
    handleLoginRedirect,
  } = useWishlist();

  const { data: settings } = useSWR("/settings", getSettings);

  useEffect(() => {
    selectedColorRef.current = selectedColor;
  }, [selectedColor]);

  useEffect(() => {
    selectedSizeRef.current = selectedSize;
  }, [selectedSize]);

  useEffect(() => {
    router.prefetch("/checkout/address");
  }, [router]);

  const loadProduct = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchProductBySlug(slug);
      if (res.success && res.data) {
        setProduct(res.data);
        const resolvedChart =
          (res.data.sizeChart as SizeChartData | null) ||
          (res.data.category?.sizeChart as SizeChartData | null) ||
          null;
        setSizeChartData(resolvedChart || DEFAULT_FALLBACK_SIZE_CHART);

        const currentSelectedColor = selectedColorRef.current;
        const currentSelectedSize = selectedSizeRef.current;

        const matchedVariant = currentSelectedColor
          ? res.data.variants?.find(
              (v: ProductVariant) => v.color?.name === currentSelectedColor,
            )
          : null;
        const matchedSize = currentSelectedSize
          ? matchedVariant?.sizes.find(
              (s: ProductVariant["sizes"][number]) =>
                s.name === currentSelectedSize,
            ) || null
          : null;

        if (matchedVariant) {
          setSelectedVariantData(matchedVariant);
          if (matchedVariant.color?.name) {
            setSelectedColor(matchedVariant.color.name);
          }
          const refreshedGallery = getVariantGalleryUrls(
            res.data,
            matchedVariant,
          );
          setSelectedImage(refreshedGallery[0] || getProductImageUrl(res.data));

          if (matchedSize) {
            setSelectedSize(canonicalizeSizeName(matchedSize.name));
            setSelectedSizeObject(matchedSize);
          } else {
            const nextAvailableSize =
              matchedVariant.sizes.find(
                (s: ProductVariant["sizes"][number]) => s.stock > 0,
              ) || null;
            const fallbackSize =
              nextAvailableSize || matchedVariant.sizes?.[0] || null;
            setSelectedSize(
              fallbackSize ? canonicalizeSizeName(fallbackSize.name) : "",
            );
            setSelectedSizeObject(fallbackSize);
          }
        } else {
          const firstAvailableVariant = res.data.variants?.find(
            (v: ProductVariant) =>
              Array.isArray(v.sizes) &&
              v.sizes.length > 0 &&
              v.sizes.some((s) => s.stock > 0),
          );

          if (firstAvailableVariant) {
            setSelectedVariantData(firstAvailableVariant);
            if (firstAvailableVariant.color?.name) {
              setSelectedColor(firstAvailableVariant.color.name);
            }
            const initialGallery = getVariantGalleryUrls(
              res.data,
              firstAvailableVariant,
            );
            setSelectedImage(initialGallery[0] || getProductImageUrl(res.data));
            const firstAvailableSize = firstAvailableVariant.sizes.find(
              (s: {
                name: string;
                stock: number;
                price: number;
                discountPrice: number;
              }) => s.stock > 0,
            );
            const resolvedSize =
              firstAvailableSize || firstAvailableVariant.sizes?.[0] || null;
            if (resolvedSize) {
              setSelectedSize(canonicalizeSizeName(resolvedSize.name));
              setSelectedSizeObject(resolvedSize);
            }
          } else {
            const firstVar = res.data.variants?.[0] || null;
            if (firstVar) {
              setSelectedVariantData(firstVar);
              if (firstVar.color?.name) {
                setSelectedColor(firstVar.color.name);
              }
              const initialGallery = getVariantGalleryUrls(res.data, firstVar);
              setSelectedImage(initialGallery[0] || getProductImageUrl(res.data));
              const firstSize = firstVar.sizes?.[0] || null;
              if (firstSize) {
                setSelectedSize(canonicalizeSizeName(firstSize.name));
                setSelectedSizeObject(firstSize);
              } else {
                setSelectedSize("");
                setSelectedSizeObject(null);
              }
            } else {
              setSelectedImage(getProductImageUrl(res.data));
              setSelectedVariantData(null);
              setSelectedSize("");
              setSelectedSizeObject(null);
            }
          }
        }

        // ── Similar Products ───────────────────────────────────────────
        const productFabrics: string[] = (res.data.fabric ?? [])
          .map((f: string) => f?.trim().toLowerCase())
          .filter(Boolean);

        let currentMinPrice = 0;
        res.data.variants?.forEach((v: ProductVariant) => {
          v.sizes?.forEach((s) => {
            const effective = getEffectivePrice(s);
            if (
              effective > 0 &&
              (currentMinPrice === 0 || effective < currentMinPrice)
            ) {
              currentMinPrice = effective;
            }
          });
        });

        const selfId = res.data._id;
        const categoryId = res.data.category?._id;

        // Admin-curated similar products (already populated by backend)
        let adminPicked: Product[] = [];
        if (Array.isArray(res.data.similarProducts)) {
          const idsToFetch: string[] = [];
          const populatedProducts: Product[] = [];

          res.data.similarProducts.forEach((p: any) => {
            if (p) {
              if (typeof p === "string") {
                if (p !== selfId) {
                  idsToFetch.push(p);
                }
              } else if (p._id && p._id !== selfId) {
                populatedProducts.push(p);
              }
            }
          });

          if (idsToFetch.length > 0) {
            try {
              const fetchRes = await fetchProducts({
                ids: idsToFetch.join(","),
                status: "Active",
              });
              if (fetchRes?.success && Array.isArray(fetchRes.products)) {
                // Keep the exact order of the original idsToFetch
                const fetchedMap = new Map<string, Product>(
                  fetchRes.products.map((p) => [p._id, p])
                );
                const fetchedInOrder = idsToFetch
                  .map((id) => fetchedMap.get(id))
                  .filter((p): p is Product => !!p);
                adminPicked = [...populatedProducts, ...fetchedInOrder];
              } else {
                adminPicked = populatedProducts;
              }
            } catch (err) {
              console.error("Failed to fetch admin curated similar products by ID:", err);
              adminPicked = populatedProducts;
            }
          } else {
            adminPicked = populatedProducts;
          }
        }

        const seen = new Set<string>([selfId]);
        const adminPicksInOrder: Product[] = [];

        // 1. Admin picks go first in their exact saved order, deduplicated
        for (const p of adminPicked) {
          if (!seen.has(p._id)) {
            seen.add(p._id);
            adminPicksInOrder.push(p);
          }
        }

        // If the admin has explicitly chosen similar products, display ONLY those products!
        if (adminPicksInOrder.length > 0) {
          setSimilarProducts(adminPicksInOrder);
        } else {
          // 2. Dynamic fallback — ONLY when admin has NOT configured any similar products
          const [tier1Res, tier2Res] = await Promise.allSettled([
            // Tier 1: same category + same fabric (if available)
            categoryId && productFabrics.length > 0
              ? fetchProducts({
                  category: categoryId,
                  fabric: productFabrics[0],
                  limit: 80,
                  status: "Active",
                })
              : Promise.resolve(null),
            // Tier 2: same category only (broader net)
            categoryId
              ? fetchProducts({
                  category: categoryId,
                  limit: 80,
                  status: "Active",
                })
              : Promise.resolve(null),
          ]);

          // Attribute sets from the current product (lower-cased for comparison)
          const toSet = (arr: string[] | undefined) =>
            new Set((arr ?? []).map((v) => v.trim().toLowerCase()));

          const selfFabrics   = toSet(res.data.fabric);
          const selfWearType  = toSet(res.data.wearType);
          const selfOccasion  = toSet(res.data.occasion);
          const selfTags      = toSet(res.data.tags);
          const selfStyle     = toSet(res.data.style);
          const selfWork      = toSet(res.data.work);

          // Helper: count overlapping values between two sets
          const overlap = (selfSet: Set<string>, otherArr: string[] | undefined) =>
            (otherArr ?? []).filter((v) => selfSet.has(v.trim().toLowerCase())).length;

          // Helper: get the minimum effective price of a product
          const getMinPrice = (p: Product): number => {
            let min = 0;
            p.variants?.forEach((v) => {
              v.sizes?.forEach((s) => {
                const ep = getEffectivePrice(s);
                if (ep > 0 && (min === 0 || ep < min)) min = ep;
              });
            });
            return min;
          };

          // Score a candidate product:
          //  - +2 per attribute field that has at least one matching value  (max +12)
          //  - price proximity: 0–15, dominant signal — exact match = 15, ₹5 000 away = 0
          //    Attributes only act as tiebreakers when prices are very close.
          const scoreProduct = (p: Product): number => {
            let score = 0;

            if (overlap(selfFabrics,  p.fabric)    > 0) score += 2;
            if (overlap(selfWearType, p.wearType)  > 0) score += 2;
            if (overlap(selfOccasion, p.occasion)  > 0) score += 2;
            if (overlap(selfTags,     p.tags)      > 0) score += 2;
            if (overlap(selfStyle,    p.style)     > 0) score += 2;
            if (overlap(selfWork,     p.work)      > 0) score += 2;

            // Price proximity bonus — 0 to 15, scaled over a ₹5 000 reference band
            if (currentMinPrice > 0) {
              const pPrice = getMinPrice(p);
              if (pPrice > 0) {
                const delta = Math.abs(pPrice - currentMinPrice);
                score += Math.max(0, 15 - (delta / 5_000) * 15);
              }
            }

            return score;
          };

          // Collect raw candidates from both tiers (deduplicated)
          const rawCandidates = new Map<string, Product>();
          for (const result of [tier1Res, tier2Res]) {
            if (result.status === "fulfilled" && result.value?.success) {
              for (const p of result.value.products ?? []) {
                if (!seen.has(p._id) && !rawCandidates.has(p._id)) {
                  rawCandidates.set(p._id, p);
                }
              }
            }
          }

          // Score and sort
          const sorted = [...rawCandidates.values()].sort(
            (a, b) => scoreProduct(b) - scoreProduct(a),
          );

          const fallbackProducts: Product[] = [];
          for (const p of sorted) {
            if (!seen.has(p._id)) {
              seen.add(p._id);
              fallbackProducts.push(p);
            }
          }

          setSimilarProducts(fallbackProducts);
        }

        // ── Recently viewed ────────────────────────────────────────────
        try {
          const RV_KEY = "__rv__";
          const priceInfo = getProductDisplayPrice(res.data);

          const entry = {
            id: res.data.slug,
            productId: res.data._id,
            name: res.data.name,
            image: getProductImageUrl(res.data),
            hoverImage: res.data.hoverImage?.url
              ? getApiImageUrl(res.data.hoverImage.url)
              : getProductImageUrl(res.data),
            price: priceInfo.price,
            mrp: priceInfo.mrp,
            discount: priceInfo.discount,
            soldOut: res.data.stock <= 0,
            rating: res.data.averageRating || 0,
          };
          const prev = JSON.parse(
            localStorage.getItem(RV_KEY) || "[]",
          ) as (typeof entry)[];
          const deduped = [
            entry,
            ...prev.filter((p) => p.id !== entry.id),
          ].slice(0, 12);
          localStorage.setItem(RV_KEY, JSON.stringify(deduped));
        } catch {
          // localStorage unavailable
        }

        if (!hasIncrementedViewRef.current) {
          hasIncrementedViewRef.current = true;
          incrementProductView(slug).catch(console.error);
        }

        fetchProductReviews(res.data._id)
          .then((revRes) => {
            if (revRes.success) setReviews(revRes.data);
          })
          .catch(console.error);
      } else {
        setError("Product not found");
      }
    } catch (e) {
      console.error(e);
      setError("Failed to load product");
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    void loadProduct();
    const handleOrderConfirmed = () => {
      void loadProduct();
    };
    window.addEventListener(ORDER_CONFIRMED_EVENT, handleOrderConfirmed);
    return () => {
      window.removeEventListener(ORDER_CONFIRMED_EVENT, handleOrderConfirmed);
    };
  }, [loadProduct]);

  const handleImageChange = (img: string) => setSelectedImage(img);

  const selectedAvailableStock = selectedSizeObject?.stock ?? 0;

  useEffect(() => {
    if (selectedAvailableStock <= 0) {
      setQuantity(1);
      return;
    }

    setQuantity((current) => Math.min(Math.max(1, current), selectedAvailableStock));
  }, [selectedAvailableStock]);

  const checkPincode = () => {
    if (pincode.length === 6) {
      setPincodeCheckMessage("Delivery by Tue, Jan 06");
    } else {
      setPincodeCheckMessage("Please enter a valid 6-digit pincode");
    }
  };

  const handleAddToCart = async () => {
    const rawToken =
      typeof window !== "undefined" ? localStorage.getItem("token") : null;
    if (rawToken && isTokenExpired(rawToken)) {
      logout();
    }

    if (!product || !selectedSize || !selectedColor) {
      toast.error("Please select a size to add to cart.");
      return;
    }
    const selectedVariant = product.variants.find(
      (variant: ProductVariant) => variant.color?.name === selectedColor,
    );
    const selectedSizeInfo = selectedVariant?.sizes.find(
      (size) => size.name === selectedSize,
    );
    if (!selectedVariant || !selectedSizeInfo) {
      toast.error("Selected variant not available.");
      return;
    }
    if (quantity > selectedSizeInfo.stock) {
      toast.error(getStockLimitMessage(selectedSizeInfo.stock));
      return;
    }
    const effectivePrice = getEffectivePrice(selectedSizeInfo);
    if (effectivePrice <= 0) {
      toast.error("Product price is not available. Please enquire.");
      return;
    }
    const variantImageUrl = getApiImageUrl(
      selectedVariant.v_image,
      product.mainImage?.url || "/assets/placeholder-product.jpg",
    );
    const resolvedDiscountPrice =
      selectedSizeInfo.discountPrice > 0 &&
      selectedSizeInfo.discountPrice < selectedSizeInfo.price
        ? selectedSizeInfo.discountPrice
        : selectedSizeInfo.price || 0;

    await addToCart(
      product._id,
      selectedVariant._id,
      quantity,
      selectedSize,
      selectedSizeInfo.price || 0,
      resolvedDiscountPrice,
      variantImageUrl,
      selectedColor,
      {
        _id: product._id,
        name: product.name,
        slug: product.slug,
        mainImage: product.mainImage,
      },
      selectedSizeInfo.stock,
    );
  };

  const handleBuyNow = () => {
    if (!product) {
      toast.error("Product not available");
      return;
    }
    if (!selectedSize) {
      toast.error("Please select a size");
      return;
    }
    if (!selectedColor) {
      toast.error("Please select a color");
      return;
    }

    const selectedVariant = product.variants.find(
      (v: ProductVariant) => v.color?.name === selectedColor,
    );
    const selectedSizeInfo = selectedVariant?.sizes.find(
      (size) => size.name === selectedSize,
    );
    if (!selectedVariant || !selectedSizeInfo) {
      toast.error("Selected variant not available");
      return;
    }

    const resolvedQuantity = Math.max(1, Number(quantity) || 1);
    if (resolvedQuantity > selectedSizeInfo.stock) {
      toast.error(getStockLimitMessage(selectedSizeInfo.stock));
      return;
    }
    const effectivePrice = getEffectivePrice(selectedSizeInfo);
    if (effectivePrice <= 0) {
      toast.error("Product price is not available. Please enquire.");
      return;
    }
    const variantImageUrl = getApiImageUrl(
      selectedVariant.v_image,
      product.mainImage?.url || "/assets/placeholder-product.jpg",
    );

    const buyNowItem = {
      product: {
        _id: product._id,
        name: product.name,
        slug: product.slug || slug,
        categorySlug: product.category?.slug,
        mainImage: product.mainImage,
        sku: product.sku,
        category: product.category
          ? {
              _id: product.category._id,
              name: product.category.name,
              slug: product.category.slug,
            }
          : undefined,
      },
      variantId: selectedVariant._id,
      variantSku: selectedVariant.v_sku || product.sku,
      size: selectedSize,
      color: selectedColor,
      quantity: resolvedQuantity,
      price: selectedSizeInfo.price || 0,
      discountPrice:
        selectedSizeInfo.discountPrice || selectedSizeInfo.price || 0,
      variantImage: variantImageUrl,
    };

    if (typeof window !== "undefined") {
      sessionStorage.setItem("buy_now_item", JSON.stringify(buyNowItem));
    }

    const checkoutUrl = `/checkout/address?buynow=1`;
    if (!isAuthenticated()) {
      redirectToLogin(router, checkoutUrl);
      return;
    }
    router.push(checkoutUrl);
  };

  const scrollToSimilarProducts = useCallback(() => {
    const target =
      document.getElementById("similar-products-section") ||
      document.getElementById("recently-viewed-section");
    target?.scrollIntoView({ behavior: "smooth" });
  }, []);

  useEffect(() => {
    if (loading || searchParams.get("scroll") !== "similar") return;
    const timeoutId = window.setTimeout(() => {
      scrollToSimilarProducts();
    }, 100);
    return () => window.clearTimeout(timeoutId);
  }, [loading, searchParams, scrollToSimilarProducts]);

  const galleryImages = useMemo(
    () => getVariantGalleryUrls(product, selectedVariantData),
    [product, selectedVariantData],
  );

  useEffect(() => {
    if (!galleryImages.length) return;
    if (selectedImage && selectedImage.startsWith("video::")) return;
    if (!selectedImage || !galleryImages.includes(selectedImage)) {
      setSelectedImage(galleryImages[0]);
    }
  }, [galleryImages, selectedImage]);

  if (loading) return <StorefrontLoadingShell message="Loading product..." />;
  if (!product) {
    return (
      <main className="flex min-h-[50vh] flex-col items-center justify-center px-4 py-16 text-center font-[family-name:var(--font-montserrat)] bg-white">
        <h1 className="text-3xl sm:text-4xl font-normal text-[#6a3f0e] font-[family-name:var(--font-optima)] mb-3">
          Product Not Available
        </h1>
        <p className="text-gray-500 max-w-md mb-8 text-sm sm:text-base leading-relaxed">
          The product you are looking for is currently unavailable or has been moved.
        </p>
        <Link
          href="/"
          className="inline-block rounded border border-[#bd9951] bg-[#bd9951] px-8 py-3 text-xs sm:text-sm font-semibold uppercase tracking-wider text-white transition-colors hover:bg-[#a38547]"
        >
          Explore Collections
        </Link>
      </main>
    );
  }

  // ── Derive colors, sizes, colorToSizes map ────────────────────────────────
  const allUniqueColors: ColorOption[] = [];
  const allUniqueSizeNames = new Set<string>();
  const colorToAvailableSizesMap = new Map<string, Set<string>>();
  const sizeOverallStockMap = new Map<string, { totalStock: number }>();

  product.variants?.forEach((v: ProductVariant) => {
    if (
      v.color &&
      typeof v.color === "object" &&
      v.color.name &&
      !allUniqueColors.some((c) => c.name === v.color!.name)
    ) {
      allUniqueColors.push({
        name: v.color.name,
        image: getApiImageUrl(
          v.v_image,
          product.mainImage?.url || "/assets/placeholder-product.jpg",
        ),
      });
    }
    if (Array.isArray(v.sizes)) {
      v.sizes?.forEach((s: { name: string; stock: number }) => {
        if (s?.name) {
          const canonicalName = canonicalizeSizeName(s.name);
          allUniqueSizeNames.add(canonicalName);
          const currentStock = sizeOverallStockMap.get(canonicalName) || {
            totalStock: 0,
          };
          currentStock.totalStock += s.stock || 0;
          sizeOverallStockMap.set(canonicalName, currentStock);
          if (
            v.color &&
            typeof v.color === "object" &&
            v.color.name
          ) {
            if (!colorToAvailableSizesMap.has(v.color.name)) {
              colorToAvailableSizesMap.set(v.color.name, new Set<string>());
            }
            colorToAvailableSizesMap.get(v.color.name)?.add(canonicalName);
          }
        }
      });
    }
  });

  const allSizesForDisplay: SizeOption[] = Array.from(allUniqueSizeNames).map(
    (sizeName) => {
      const stockInfo = sizeOverallStockMap.get(sizeName);
      return {
        name: sizeName,
        available: stockInfo ? stockInfo.totalStock > 0 : false,
        left: stockInfo ? stockInfo.totalStock : 0,
      };
    },
  );

  const isFreeSizeOnly =
    (allSizesForDisplay.length > 0 &&
      allSizesForDisplay.every((s) => {
        const canonical = canonicalizeSizeName(s.name);
        return canonical === "Free Size" || canonical === "One Size";
      })) ||
    product?.category?.sizeMode === "free";

  const handleColorChange = (color: ColorOption) => {
    setSelectedColor(color.name);
    const newlySelectedVariant =
      product?.variants.find((v) => v.color?.name === color.name) || null;
    setSelectedVariantData(newlySelectedVariant);
    const nextGallery = getVariantGalleryUrls(product, newlySelectedVariant);
    setSelectedImage(nextGallery[0] || color.image);

    const availableSizesForNewColor = colorToAvailableSizesMap.get(color.name);
    const currentSelectedCanonical = selectedSize ? canonicalizeSizeName(selectedSize) : "";
    if (
      currentSelectedCanonical &&
      availableSizesForNewColor &&
      !availableSizesForNewColor.has(currentSelectedCanonical)
    ) {
      setSelectedSize("");
      setSelectedSizeObject(null);
    }
    if (
      !selectedSize &&
      availableSizesForNewColor &&
      availableSizesForNewColor.size > 0
    ) {
      const autoSelectedSizeName = Array.from(availableSizesForNewColor)[0];
      setSelectedSize(autoSelectedSizeName);
      if (newlySelectedVariant) {
        const autoSelectedSizeObject = newlySelectedVariant.sizes.find(
          (s) => canonicalizeSizeName(s.name) === autoSelectedSizeName,
        );
        setSelectedSizeObject(autoSelectedSizeObject || null);
      }
    } else if (selectedSize && newlySelectedVariant) {
      const currentSelectedSizeObject = newlySelectedVariant.sizes.find(
        (s) => canonicalizeSizeName(s.name) === currentSelectedCanonical,
      );
      setSelectedSizeObject(currentSelectedSizeObject || null);
    }
  };

  const handleSizeChange = (sizeName: string) => {
    const canonical = canonicalizeSizeName(sizeName);

    // 1. Check if the currently selected variant has this size with stock > 0
    let targetVariant = selectedVariantData;
    let foundSize = targetVariant?.sizes?.find(
      (s) => canonicalizeSizeName(s.name) === canonical,
    );

    // If current variant does not have this size or has stock <= 0, search other variants
    if (!foundSize || foundSize.stock <= 0) {
      // Prioritize a variant that has this size in stock
      const variantWithStock = product?.variants?.find((v) =>
        v.sizes?.some(
          (s) => canonicalizeSizeName(s.name) === canonical && s.stock > 0,
        ),
      );

      const targetToSwitch =
        variantWithStock ||
        product?.variants?.find((v) =>
          v.sizes?.some((s) => canonicalizeSizeName(s.name) === canonical),
        );

      if (targetToSwitch && targetToSwitch !== selectedVariantData) {
        targetVariant = targetToSwitch;
        foundSize = targetVariant.sizes?.find(
          (s) => canonicalizeSizeName(s.name) === canonical,
        );

        if (targetVariant.color?.name) {
          const colorName = targetVariant.color.name;
          const colorOption = allUniqueColors.find((c) => c.name === colorName) || {
            name: colorName,
            image: getApiImageUrl(
              targetVariant.v_image,
              product?.mainImage?.url || "/assets/placeholder-product.jpg",
            ),
          };
          setSelectedColor(colorName);
          setSelectedVariantData(targetVariant);
          const nextGallery = getVariantGalleryUrls(product, targetVariant);
          setSelectedImage(nextGallery[0] || colorOption.image);
        }
      }
    }

    setSelectedSize(canonical);
    setSelectedSizeObject(foundSize || null);
  };

  // ── Price derivation ──────────────────────────────────────────────────────
  //
  // Resolve the size object to read price from.
  // Prefer selectedSizeObject; fall back to the first size of the selected
  // variant, then the very first size across all variants.
  // This avoids reading a stale/mismatched fallback size.
  //
  const resolvedSize: { price: number; discountPrice: number } | null =
    selectedSizeObject ??
    selectedVariantData?.sizes?.[0] ??
    product.variants?.[0]?.sizes?.[0] ??
    null;

  // A discount only exists when discountPrice > 0 AND discountPrice < price
  const hasDiscount = resolvedSize ? sizeHasDiscount(resolvedSize) : false;

  // What the customer pays
  const currentSelectedPrice: number = resolvedSize
    ? getEffectivePrice(resolvedSize)
    : 0;

  const currentSelectedOriginalPrice: number = resolvedSize?.price ?? 0;

  const currentSelectedDiscount: string =
    hasDiscount && resolvedSize && resolvedSize.price > 0
      ? `${Math.round(((resolvedSize.price - resolvedSize.discountPrice) / resolvedSize.price) * 100)}`
      : "0";

  const isProductOutOfStock =
    selectedSizeObject ? selectedSizeObject.stock <= 0 : product.stock <= 0;

  const isProductUnavailable =
    isProductOutOfStock || currentSelectedPrice < 0;
  // ─────────────────────────────────────────────────────────────────────────

  const productInfoData: ProductInfoData = {
    title: product.name,
    productCode: product.sku,
    rating: product.averageRating || 0,
    mainDescription: product.shortDescription || "",
    selectedPrice: currentSelectedPrice,
    selectedOriginalPrice: currentSelectedOriginalPrice,
    selectedDiscount: currentSelectedDiscount,
    description: product.description,
    colors: allUniqueColors,
    allSizes: allSizesForDisplay,
    colorToAvailableSizesMap: Object.fromEntries(
      Array.from(colorToAvailableSizesMap.entries()).map(
        ([color, sizesSet]) => [color, Array.from(sizesSet)],
      ),
    ),
    specifications: product.specifications || [],
  };

  // ── Related Products ──────────────────────────────────────────────────────
  const productFabricSet = new Set(
    (product.fabric ?? []).map((f: string) => f.trim().toLowerCase()),
  );
  const currentSelectedVariant =
    product.variants.find((variant) => variant.color?.name === selectedColor) ||
    null;

  const adminPickedIds = new Set<string>(
    Array.isArray(product.similarProducts)
      ? (product.similarProducts as Array<{ _id: string } | string>)
          .map((p) => {
            if (typeof p === "string") return p;
            if (p && typeof p === "object" && p._id) return String(p._id);
            return "";
          })
          .filter((id): id is string => Boolean(id))
      : [],
  );

  const relatedProductsData: RelatedProduct[] = similarProducts
    .map((p: Product, idx: number) => {
      const priceInfo = getProductDisplayPrice(p);
      const isAdminPick = adminPickedIds.has(String(p._id));

      return {
        id: p.slug,
        productId: p._id,
        name: p.name,
        image: getProductImageUrl(p),
        hoverImage: p.hoverImage?.url
          ? getApiImageUrl(p.hoverImage.url)
          : getProductImageUrl(p),
        price: priceInfo.price,
        mrp: priceInfo.mrp,
        discount: priceInfo.discount,
        soldOut: p.stock <= 0,
        rating: p.averageRating || 0,
        _isAdminPick: isAdminPick,
        // Admin picks keep their original index; fallbacks sort by relevance after
        _sortKey: isAdminPick ? idx : 10000 + idx,
        _sameCategory: p.category?._id === product.category?._id,
        _sameFabric: (p.fabric ?? []).some((f: string) =>
          productFabricSet.has(f.trim().toLowerCase()),
        ),
      };
    })
    .sort((a, b) => {
      // Admin picks first (preserve order), then fallbacks sorted by relevance
      if (a._isAdminPick && b._isAdminPick) return a._sortKey - b._sortKey;
      if (a._isAdminPick) return -1;
      if (b._isAdminPick) return 1;
      const score = (x: typeof a) =>
        (x._sameCategory ? 4 : 0) + (x._sameFabric ? 2 : 0);
      return score(b) - score(a);
    })
    .map(({ _sameCategory, _sameFabric, _isAdminPick, _sortKey, ...rest }) => rest);
  // ─────────────────────────────────────────────────────────────────────────

  return (
    <div className="font-[family-name:var(--font-montserrat)] bg-[#f9f9f9]">
      <Breadcrumb
        title={product.name}
        categoryName={product.category?.name}
        categorySlug={product.category?.slug}
      />

      <div className="container mx-auto md:px-8 px-4">
        <div className="lg:hidden mb-4 mt-2">
          <h1 className="text-2xl font-medium text-[#683e14] mb-2 font-[family-name:var(--font-optima)]">
            {product.name}
          </h1>
        </div>
        

        <div className="flex flex-col lg:flex-row md:gap-13">
          <div className="lg:w-7/12">
            <ProductImageGallery
              images={galleryImages}
              selectedImage={selectedImage || galleryImages[0]}
              onImageChange={handleImageChange}
              title={product.name}
              isWishlisted={isProductInWishlist(product._id)}
              onToggleWishlist={() => toggleProductInWishlist(product._id, product)}
              onScrollToSimilar={scrollToSimilarProducts}
              videoUrl={
                selectedVariantData?.v_video?.url
                  ? getApiImageUrl(selectedVariantData.v_video.url)
                  : product.video?.url
                    ? getApiImageUrl(product.video.url)
                    : undefined
              }
              videoMimeType={
                selectedVariantData?.v_video?.mimeType ||
                product.video?.mimeType
              }
            />
          </div>

          <div className="lg:w-5/12">
            <ProductInfo
              product={productInfoData}
              selectedSize={selectedSize}
              setSelectedSize={handleSizeChange}
              selectedColor={selectedColor}
              onColorChange={handleColorChange}
              quantity={quantity}
              setQuantity={setQuantity}
              maxQuantity={selectedAvailableStock}
              onQuantityLimitReached={(count) =>
                toast.error(getStockLimitMessage(count))
              }
              onEnquire={() => setEnquireModalOpen(true)}
              onSizeChartOpen={() => setSizeChartOpen(true)}
              onAddToCart={handleAddToCart}
              onBuyNow={handleBuyNow}
              pincode={pincode}
              setPincode={setPincode}
              pincodeMessage={pincodeMessage}
              checkPincode={checkPincode}
              isOutOfStock={isProductOutOfStock}
              selectedVariantData={selectedVariantData}
              selectedVariantSizes={currentSelectedVariant?.sizes || []}
              hasSizeChart={Boolean(sizeChartData) && !isFreeSizeOnly}
              settings={settings}
            />
          </div>
        </div>
      </div>

      <ProductTabs
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        description={product.description}
        materialCare={product.materialCare || "N/A"}
      />

      <ProductReviews
        productId={product._id}
        initialReviews={reviews}
        overallRating={product.averageRating || 0}
        totalReviews={product.totalReviews || 0}
        limit={5}
        viewAllHref={buildProductReviewsHref(product)}
      />

      <RelatedProducts
        similarProducts={relatedProductsData}
        isProductInWishlist={isProductInWishlist}
        onToggleWishlist={toggleProductInWishlist}
        currentSlug={slug}
      />
      <EnquireModal
        isOpen={enquireModalOpen}
        onClose={() => setEnquireModalOpen(false)}
        productTitle={product.name}
        sizes={productInfoData.allSizes}
        defaultSize={selectedSize}
        badgeImage={getEnquiryImageUrl(settings)}
      />

      <SizeChartModal
        isOpen={sizeChartOpen && !isFreeSizeOnly}
        onClose={() => setSizeChartOpen(false)}
        selectedColor={selectedColor}
        colorToAvailableSizesMap={productInfoData.colorToAvailableSizesMap}
        selectedSize={selectedSize}
        setSelectedSize={setSelectedSize}
        sizeChartData={isFreeSizeOnly ? null : sizeChartData}
        onAddToCart={handleAddToCart}
        onAddToWishlist={() => toggleProductInWishlist(product._id, product)}
        isWishlisted={isProductInWishlist(product._id)}
      />

      <WishlistLoginModal
        isOpen={isLoginModalOpen}
        onClose={closeLoginModal}
        onLogin={handleLoginRedirect}
      />
    </div>
  );
};

export default ProductDetailClient;
