"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CreditCard,
  ShoppingBag,
  BarChart2,
  ShoppingCart,
} from "lucide-react";
import ReportExportMenu from "@/components/admin/common/ReportExportMenu";
import DateRangeControl from "@/components/admin/common/DateRangeControl";
import SalesPageHeader from "@/components/admin/sales/SalesPageHeader";
import AbandonedCarts from "@/components/admin/sales/AbandonedCarts";
import BestSellingProducts from "@/components/admin/sales/BestSellingProducts";
import FiltersBar from "@/components/admin/sales/FiltersBar";
import MostViewedItems from "@/components/admin/sales/MostViewedItems";
import SalesRevenueChart from "@/components/admin/layout/SalesRevenueChart";
import StatsRow from "@/components/admin/sales/StatsRow";
import TrafficSources from "@/components/admin/sales/TrafficSource";

import {
  getBestSellingItems,
  getAbandonedCarts,
} from "@/services/salesService";
import { getOrderStats } from "@/services/orderService";
import { useMostViewed } from "@/hooks/useMostViewed";
import SalesTrendsChart from "@/components/admin/sales/SalesPageHeader";
import {
  downloadCsvReport,
  downloadExcelReport,
  downloadPdfReport,
} from "@/utils/reportExport";
import { useDateRange } from "@/hooks/useDateRange";

const MOCK_TRAFFIC_SOURCES = [
  { label: "Direct", percentage: 45, color: "bg-primary" },
  { label: "Search", percentage: 30, color: "bg-emerald-500" },
  { label: "Social", percentage: 15, color: "bg-amber-500" },
  { label: "Referral", percentage: 10, color: "bg-slate-300" },
];

const formatCurrency = (amount) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount ?? 0);

export default function SalesPage() {
  const [bestSellingProducts, setBestSellingProducts] = useState([]);
  const [stats, setStats] = useState([]);
  const [abandonedCarts, setAbandonedCarts] = useState([]);
  const [period, setPeriod] = useState("weekly");
  const [fetchError, setFetchError] = useState(null);
  const [isExporting, setIsExporting] = useState(false);
  const [filters, setFilters] = useState([]);
  const {
    rangeType,
    setRangeType,
    customStartDate,
    setCustomStartDate,
    customEndDate,
    setCustomEndDate,
    dateRange,
    dateRangeLabel,
  } = useDateRange("last_365_days");

  const reportRangeQuery = useMemo(
    () => ({
      startDate: dateRange.startDate.toISOString().split("T")[0],
      endDate: dateRange.endDate.toISOString().split("T")[0],
    }),
    [dateRange.endDate, dateRange.startDate],
  );

  const mostViewedQuery = useMemo(
    () => ({ ...reportRangeQuery }),
    [reportRangeQuery],
  );

  const { items, loading: mostViewedLoading } = useMostViewed(5, mostViewedQuery);

  useEffect(() => {
    getBestSellingItems({
      limit: 5,
      ...reportRangeQuery,
    })
      .then((res) => setBestSellingProducts(res.data || []))
      .catch((err) => setFetchError(err.message));
  }, [reportRangeQuery]);

  const bestSellingByUnits = useMemo(
    () =>
      [...bestSellingProducts]
        .filter(
          (product) =>
            product &&
            product.productId &&
            product.name &&
            product.totalRevenue != null,
        )
        .sort(
          (a, b) =>
            (b.unitsSold || 0) - (a.unitsSold || 0) ||
            (b.totalRevenue || 0) - (a.totalRevenue || 0),
        ),
    [bestSellingProducts],
  );

  useEffect(() => {
    getOrderStats(
      reportRangeQuery.startDate,
      reportRangeQuery.endDate,
    ).then((order) => {
      if (!order.success) return;
      const { totalRevenue, totalOrders } = order.data;
      setStats([
        {
          label: "Total Sales",
          value: formatCurrency(totalRevenue),
          change: "12%",
          trend: "up",
          icon: CreditCard,
          accentColor: "bg-primary/10 text-black",
        },
        {
          label: "Total Orders",
          value: totalOrders,
          change: "15%",
          trend: "up",
          icon: ShoppingBag,
          accentColor: "bg-emerald-500/10 text-emerald-600",
        },
        {
          label: "Average Order Value",
          value: formatCurrency(
            totalRevenue > 0 ? totalRevenue / totalOrders : 0,
          ),
          change: "10%",
          trend: "up",
          icon: BarChart2,
          accentColor: "bg-amber-500/10 text-amber-600",
        },
        {
          label: "Open Abandoned Carts",
          value: abandonedCarts.length,
          change: "",
          trend: "down",
          icon: ShoppingCart,
          accentColor: "bg-indigo-500/10 text-indigo-600",
        },
      ]);
    });
  }, [abandonedCarts.length, reportRangeQuery.endDate, reportRangeQuery.startDate]);

  useEffect(() => {
    getAbandonedCarts(20)
      .then((res) => {
        if (res.success) setAbandonedCarts(res.data);
      })
      .catch(() => {});
  }, []);

  const handleFiltersChange = (filter) => {
    console.log(filter);
    setFilters(filter);
  };

  const getDateRangeLabel = () => {
    return dateRangeLabel;
  };

  const handleDownloadPdf = async () => {
    setIsExporting(true);
    try {
      const sections = [
        {
          title: "1. Overview Metrics",
          description: "Summary of key sales, order volumes, and customer trends.",
          columns: [
            { key: "metric", label: "Performance Metric" },
            { key: "value", label: "Value" },
            { key: "change", label: "Period Trend / Growth" },
          ],
          rows: stats.map((stat) => ({
            metric: stat.label,
            value: String(stat.value ?? "-"),
            change: stat.change || "-",
          })),
        },
        {
          title: "2. Best Selling Products",
          description: "Top products ranked by total units sold and revenue generated.",
          columns: [
            { key: "rank", label: "#" },
            { key: "name", label: "Product Name" },
            { key: "units", label: "Units Sold" },
            { key: "revenue", label: "Total Revenue" },
          ],
          rows: bestSellingByUnits.map((product, idx) => ({
            rank: idx + 1,
            name: product.name || "-",
            units: (product.unitsSold || 0).toLocaleString("en-IN"),
            revenue: `Rs. ${(product.totalRevenue || 0).toLocaleString("en-IN")}`,
          })),
        },
        {
          title: "3. Most Viewed Products",
          description: "Products with the highest customer views and store engagement.",
          columns: [
            { key: "rank", label: "#" },
            { key: "name", label: "Product Name" },
            { key: "category", label: "Category" },
            { key: "views", label: "Total Views" },
          ],
          rows: items.map((item, idx) => ({
            rank: idx + 1,
            name: item.name || "-",
            category: item.category || "-",
            views: (item.views || 0).toLocaleString("en-IN"),
          })),
        },
      ];

      await downloadPdfReport({
        filename: `sales_report_${rangeType}_${new Date().toISOString().split("T")[0]}`,
        title: "Sales Report",
        meta: [
          `Period: ${rangeType}`,
          `Date Range: ${getDateRangeLabel()}`,
          `Generated on: ${new Date().toLocaleString("en-IN")}`,
        ],
        sections,
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handleDownloadExcel = async () => {
    setIsExporting(true);
    try {
      const sections = [
        {
          title: "1. Overview Metrics",
          description: "Summary of key sales, order volumes, and customer trends.",
          columns: [
            { key: "metric", label: "Performance Metric" },
            { key: "value", label: "Value" },
            { key: "change", label: "Period Trend / Growth" },
          ],
          rows: stats.map((stat) => ({
            metric: stat.label,
            value: String(stat.value ?? "-"),
            change: stat.change || "-",
          })),
        },
        {
          title: "2. Best Selling Products",
          description: "Top products ranked by total units sold and revenue generated.",
          columns: [
            { key: "rank", label: "#" },
            { key: "name", label: "Product Name" },
            { key: "units", label: "Units Sold" },
            { key: "revenue", label: "Total Revenue (INR)" },
          ],
          rows: bestSellingByUnits.map((product, idx) => ({
            rank: idx + 1,
            name: product.name || "-",
            units: product.unitsSold || 0,
            revenue: product.totalRevenue || 0,
          })),
        },
        {
          title: "3. Most Viewed Products",
          description: "Products with the highest customer views and store engagement.",
          columns: [
            { key: "rank", label: "#" },
            { key: "name", label: "Product Name" },
            { key: "category", label: "Category" },
            { key: "views", label: "Total Views" },
          ],
          rows: items.map((item, idx) => ({
            rank: idx + 1,
            name: item.name || "-",
            category: item.category || "-",
            views: item.views || 0,
          })),
        },
      ];

      await downloadExcelReport({
        filename: `sales_report_${rangeType}_${new Date().toISOString().split("T")[0]}`,
        title: "Studio By Sheetal - Sales Report",
        meta: [
          `Period: ${rangeType}`,
          `Date Range: ${getDateRangeLabel()}`,
          `Generated on: ${new Date().toLocaleString("en-IN")}`,
        ],
        sections,
      });
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <main className="flex-1 px-4 lg:px-10 max-w-350 mx-auto w-full">
      <div className="mb-6 flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white px-4 py-4 shadow-sm lg:flex-row lg:items-end lg:justify-between">
        <DateRangeControl
          rangeType={rangeType}
          customStartDate={customStartDate}
          customEndDate={customEndDate}
          onRangeTypeChange={setRangeType}
          onCustomStartDateChange={setCustomStartDate}
          onCustomEndDateChange={setCustomEndDate}
        />

        <ReportExportMenu
          busy={isExporting}
          onExportPdf={handleDownloadPdf}
          onExportExcel={handleDownloadExcel}
        />
      </div>

      <StatsRow stats={stats} />

      {/* <FiltersBar period={period} onApply={handleFiltersChange} onPeriodChange={setPeriod} /> */}

      <SalesRevenueChart
        onPeriodChange={setPeriod}
      />

      <br />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 mb-8">
        <BestSellingProducts products={bestSellingByUnits} error={fetchError} />
        <MostViewedItems items={mostViewedLoading ? [] : items} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <TrafficSources sources={MOCK_TRAFFIC_SOURCES} />
        <AbandonedCarts carts={abandonedCarts} />
      </div>
    </main>
  );
}
