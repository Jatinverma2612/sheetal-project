import { API_BASE_URL } from "../services/api";
import { getLogoUrl } from "../services/settingsService";
import {
  getSeoSettings,
  type SeoSocialLink,
} from "../services/seoSettingsService";
import type { FooterBlock, RawFooterBlock } from "./FooterClient";

export interface FooterStaticPageItem {
  _id: string;
  title: string;
  slug: string;
  footerPlacement: string;
}

export interface FooterResolvedData {
  layout: FooterBlock[];
  whatsapp?: string;
  logoUrl?: string;
  socialMediaLinks: SeoSocialLink[];
  loaded: boolean;
}

export const normalizeFooterHref = (href: string): string => {
  if (!href) return "/";
  const trimmed = href.trim();
  const map: Record<string, string> = {
    "/sitemap": "/sitemap",
    "/shop": "/sitemap",
    "/track-order": "/my-account/orders",
    "/return-order": "/my-account/orders",
    "/our-story": "/about-us#our-story",
    "/terms-of-use": "/terms-and-conditions",
    "/terms-conditions": "/terms-and-conditions",
    "/return-policy": "/return-exchange-policy",
    "/return-and-exchange-policy": "/return-exchange-policy",
    "/returns": "/return-exchange-policy",
    "/returne-policy": "/return-exchange-policy",
  };
  return map[trimmed] || trimmed;
};

export const isDummyTestPage = (page: { title?: string; slug?: string }) => {
  const text = `${page.title || ""} ${page.slug || ""}`.toLowerCase().trim();
  return (
    /^(test|tester|new test page|this is a test page|test one|test-one|testing)$/i.test(
      text,
    ) || /^test\s*\d*$/i.test(text)
  );
};

export const defaultFooterLayout: FooterBlock[] = [
  {
    id: "double-col",
    type: "double",
    title: "Information",
    hidden: false,
    columns: [
      {
        id: "sub-1",
        hidden: false,
        links: [
          { id: "1", label: "Our Story", href: "/about-us#our-story" },
          { id: "2", label: "Blog", href: "/blog" },
          { id: "3", label: "FAQ's", href: "/faq" },
          { id: "4", label: "Contact us", href: "/contact-us" },
        ],
      },
      {
        id: "sub-2",
        hidden: false,
        links: [
          { id: "5", label: "My Account", href: "/my-account" },
          { id: "6", label: "Track Order", href: "/my-account/orders" },
          { id: "7", label: "Return Order", href: "/my-account/orders" },
          { id: "8", label: "Sitemap", href: "/sitemap" },
        ],
      },
    ],
  },
  {
    id: "single-col",
    type: "single",
    title: "Quick Links",
    hidden: false,
    links: [
      { id: "9", label: "Privacy Policy", href: "/privacy-policy" },
      {
        id: "10",
        label: "Return & Exchange Policy",
        href: "/return-exchange-policy",
      },
      { id: "11", label: "Shipping Policy", href: "/shipping-policy" },
      { id: "12", label: "Terms of Use", href: "/terms-and-conditions" },
    ],
  },
];

const isNewFormat = (layout: RawFooterBlock[]): layout is FooterBlock[] =>
  layout.length > 0 &&
  (layout[0].type === "double" || layout[0].type === "single");

const isOldFlatFormat = (layout: RawFooterBlock[]): boolean =>
  layout.length > 0 &&
  !Object.prototype.hasOwnProperty.call(layout[0], "type") &&
  Array.isArray(layout[0].links);

const convertOldToNew = (old: RawFooterBlock[]): FooterBlock[] => {
  const isValidFooterLink = (link: {
    id?: string;
    label?: string;
    href?: string;
    hidden?: boolean;
  }): link is {
    id: string;
    label: string;
    href: string;
    hidden?: boolean;
  } => Boolean(link?.id && link?.label && link?.href);

  const doubleBlock: FooterBlock = {
    id: "double-col",
    type: "double",
    title: old[0]?.title || "Information",
    hidden: false,
    columns: old.slice(0, 2).map((section, index) => ({
      id: section.id || `sub-${index}`,
      hidden: section.hidden || false,
      links: (section.links || [])
        .filter(isValidFooterLink)
        .filter((link) => !link.hidden),
    })),
  };

  const thirdBlock = old[2];
  const singleBlock: FooterBlock = thirdBlock
    ? {
        id: thirdBlock.id || "single-col",
        type: "single",
        title: thirdBlock.title || "Quick Links",
        hidden: thirdBlock.hidden || false,
        links: (thirdBlock.links || [])
          .filter(isValidFooterLink)
          .filter((link) => !link.hidden),
      }
    : {
        id: "single-col",
        type: "single",
        title: "Quick Links",
        hidden: false,
        links: [],
      };

  return [doubleBlock, singleBlock];
};

const appendStaticPages = (
  baseLayout: FooterBlock[],
  footerPages: FooterStaticPageItem[],
): FooterBlock[] => {
  const nextLayout = JSON.parse(JSON.stringify(baseLayout)) as FooterBlock[];
  nextLayout.forEach((block) => {
    if (block.type === "double") {
      block.columns.forEach((column) => {
        column.links = column.links
          .filter(
            (link) => !String(link.id || "").startsWith("static-page-"),
          )
          .map((link) => ({
            ...link,
            href: normalizeFooterHref(link.href),
          }));
      });
    } else {
      block.links = block.links
        .filter((link) => !String(link.id || "").startsWith("static-page-"))
        .map((link) => ({
          ...link,
          href: normalizeFooterHref(link.href),
        }));
    }
  });

  const validFooterPages = (footerPages || []).filter(
    (page) => !isDummyTestPage(page),
  );

  if (!validFooterPages.length) return nextLayout;

  const doubleBlock = nextLayout.find(
    (block): block is Extract<FooterBlock, { type: "double" }> =>
      block.type === "double",
  );
  const singleBlock = nextLayout.find(
    (block): block is Extract<FooterBlock, { type: "single" }> =>
      block.type === "single",
  );

  validFooterPages.forEach((page) => {
    if (page.footerPlacement === "footer_column_3") {
      if (!singleBlock) return;
      singleBlock.hidden = false;
      const href = `/${page.slug}`;
      if (singleBlock.links.some((link) => link.href === href)) return;
      singleBlock.links.push({
        id: `static-page-${page._id}`,
        label: page.title,
        href,
      });
      return;
    }

    if (!doubleBlock) return;
    doubleBlock.hidden = false;
    const columnIndex = page.footerPlacement === "footer_column_2" ? 1 : 0;
    const column = doubleBlock.columns[columnIndex];
    if (!column) return;

    column.hidden = false;
    const href = `/${page.slug}`;
    if (column.links.some((link) => link.href === href)) return;
    column.links.push({
      id: `static-page-${page._id}`,
      label: page.title,
      href,
    });
  });

  return nextLayout;
};

export function buildFooterData(params: {
  settings?: Record<string, unknown> | null;
  footerPages?: FooterStaticPageItem[];
  socialMediaLinks?: SeoSocialLink[];
  loaded?: boolean;
}): FooterResolvedData {
  const settings = (params.settings || {}) as Record<string, unknown>;
  const footerPages = params.footerPages || [];
  const socialMediaLinks = params.socialMediaLinks || [];
  const loaded = params.loaded ?? true;

  const raw = (settings.footerLayout || []) as RawFooterBlock[];
  const whatsapp =
    typeof settings.supportWhatsapp === "string"
      ? settings.supportWhatsapp
      : undefined;
  const logoUrl = getLogoUrl(settings as { logo?: { url?: string } });

  if (!Array.isArray(raw) || raw.length === 0) {
    return {
      layout: appendStaticPages(defaultFooterLayout, footerPages),
      whatsapp,
      logoUrl,
      socialMediaLinks,
      loaded,
    };
  }

  const hasNavbarStructure =
    Object.prototype.hasOwnProperty.call(raw[0], "isDroppable") ||
    Object.prototype.hasOwnProperty.call(raw[0], "children");
  if (hasNavbarStructure) {
    return {
      layout: appendStaticPages(defaultFooterLayout, footerPages),
      whatsapp,
      logoUrl,
      socialMediaLinks,
      loaded,
    };
  }

  if (isNewFormat(raw)) {
    return {
      layout: appendStaticPages(raw, footerPages),
      whatsapp,
      logoUrl,
      socialMediaLinks,
      loaded,
    };
  }

  if (isOldFlatFormat(raw)) {
    return {
      layout: appendStaticPages(convertOldToNew(raw), footerPages),
      whatsapp,
      logoUrl,
      socialMediaLinks,
      loaded,
    };
  }

  return {
    layout: appendStaticPages(defaultFooterLayout, footerPages),
    whatsapp,
    logoUrl,
    socialMediaLinks,
    loaded,
  };
}

export async function fetchFooterDataNoStore(
  preloadedSocialLinks?: SeoSocialLink[],
): Promise<FooterResolvedData> {
  try {
    const [settingsResult, pagesResult, seoSocialLinks] = await Promise.all([
      fetch(`${API_BASE_URL}/settings`, { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
      fetch(`${API_BASE_URL}/pages/public/footer`, { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
      preloadedSocialLinks !== undefined
        ? Promise.resolve(preloadedSocialLinks)
        : getSeoSettings()
            .then((seo) =>
              Array.isArray(seo?.socialMediaLinks) ? seo.socialMediaLinks : [],
            )
            .catch(() => [] as SeoSocialLink[]),
    ]);

    const settings =
      settingsResult?.data && typeof settingsResult.data === "object"
        ? (settingsResult.data as Record<string, unknown>)
        : null;
    const footerPages = Array.isArray(pagesResult?.pages)
      ? (pagesResult.pages as FooterStaticPageItem[])
      : [];

    if (!settings) {
      return {
        layout: defaultFooterLayout,
        socialMediaLinks: seoSocialLinks,
        loaded: false,
      };
    }

    return buildFooterData({
      settings,
      footerPages,
      socialMediaLinks: seoSocialLinks,
      loaded: true,
    });
  } catch {
    return {
      layout: defaultFooterLayout,
      socialMediaLinks: preloadedSocialLinks || [],
      loaded: false,
    };
  }
}
