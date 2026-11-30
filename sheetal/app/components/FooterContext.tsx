"use client";

import React, { createContext, useContext } from "react";
import type { FooterResolvedData } from "./footerData";

const FooterContext = createContext<FooterResolvedData | null>(null);

export const FooterProvider = ({
  initialData,
  children,
}: {
  initialData: FooterResolvedData;
  children: React.ReactNode;
}) => {
  return (
    <FooterContext.Provider value={initialData}>
      {children}
    </FooterContext.Provider>
  );
};

export const useFooterInitialData = () => useContext(FooterContext);
