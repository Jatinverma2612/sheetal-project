"use client";

import React, { useState, useEffect } from "react";
import FooterClient from "./FooterClient";
import { useFooterInitialData } from "./FooterContext";
import {
  fetchFooterDataNoStore,
  type FooterResolvedData,
} from "./footerData";

const EMPTY_FOOTER_STATE: FooterResolvedData = {
  layout: [],
  socialMediaLinks: [],
  loaded: false,
};

const Footer = () => {
  const initialData = useFooterInitialData();
  const hasServerFooter = Boolean(initialData?.loaded);
  const [footerData, setFooterData] = useState<FooterResolvedData>(() =>
    hasServerFooter && initialData ? initialData : EMPTY_FOOTER_STATE,
  );

  useEffect(() => {
    let isActive = true;

    // Only sync from network if SSR failed or returned unloaded fallback;
    // also keep fresh across client navigations without ever flashing unhidden defaults.
    const syncFooter = async () => {
      const fresh = await fetchFooterDataNoStore();
      if (!isActive || !fresh.loaded) return;
      setFooterData((prev) => {
        if (JSON.stringify(prev) === JSON.stringify(fresh)) {
          return prev;
        }
        return fresh;
      });
    };

    void syncFooter();

    return () => {
      isActive = false;
    };
  }, []);

  return (
    <FooterClient
      layout={footerData.layout}
      whatsapp={footerData.whatsapp}
      logoUrl={footerData.logoUrl}
      socialMediaLinks={footerData.socialMediaLinks}
    />
  );
};

export default Footer;
