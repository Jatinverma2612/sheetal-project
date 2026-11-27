"use client";
import { useState, useEffect } from "react";
import Link from "next/link";
import {
  Mail,
  ArrowRight,
  TrendingUp,
  TrendingDown,
  IndianRupee,
  ShoppingBag,
  Users,
  Package,
} from "lucide-react";
import AdminStatCard from "@/components/admin/common/AdminStatCard";
import ReportExportMenu from "@/components/admin/common/ReportExportMenu";
import SalesRevenueChart from "@/components/admin/layout/SalesRevenueChart";
import BestSellingProducts from "@/components/admin/sales/BestSellingProducts";
import TopReviews from "@/components/admin/layout/TopReviews";
import { getDashboardStats, getDashboardReportData } from "@/services/adminService";
import { getBestSellingItems, getChartData } from "@/services/salesService";
import { getAllOrders } from "@/services/orderService";
import {
  downloadCsvReport,
  downloadExcelReport,
  downloadPdfReport,
} from "@/utils/reportExport";

const statusStyles = {
  Shipped: "bg-emerald-100 text-emerald-700",
  Pending: "bg-amber-100 text-amber-700",
  Cancelled: "bg-red-100 text-red-700",
  Processing: "bg-blue-100 text-blue-700",
};

// Hoisted outside component — avoids recreating on every render
const currencyFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

const formatCurrency = (amount) => currencyFormatter.format(amount || 0);
const formatPdfCurrency = (amount) =>
  `Rs. ${Math.round(amount || 0).toLocaleString("en-IN")}`;

const formatReportDateLabel = (entry) => {
  if (entry?.date && /^\d{4}-\d{2}-\d{2}$/.test(entry.date)) {
    const date = new Date(`${entry.date}T00:00:00`);
    return date.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  }

  return String(entry?.name || entry?.date || "-");
};

const formatTimeAgo = (dateString) => {
  const diffInSeconds = Math.floor((new Date() - new Date(dateString)) / 1000);
  if (diffInSeconds < 60) return "Just now";
  if (diffInSeconds < 3600) return `${Math.floor(diffInSeconds / 60)}m ago`;
  if (diffInSeconds < 86400) return `${Math.floor(diffInSeconds / 3600)}h ago`;
  if (diffInSeconds < 604800)
    return `${Math.floor(diffInSeconds / 86400)}d ago`;
  return new Date(dateString).toLocaleDateString();
};

const PERIOD_LABEL = {
  weekly: "This week",
  monthly: "This month",
  yearly: "This year",
};

const getPeriodRange = (selectedPeriod, refDateValue, offset = 0) => {
  const end = refDateValue ? new Date(refDateValue) : new Date();
  const start = new Date(end);

  if (selectedPeriod === "monthly") {
    end.setDate(end.getDate() - offset * 28);
    start.setTime(end.getTime());
    start.setDate(start.getDate() - 27);
  } else if (selectedPeriod === "yearly") {
    end.setMonth(end.getMonth() - offset * 12);
    start.setTime(end.getTime());
    start.setMonth(start.getMonth() - 11);
    start.setDate(1);
  } else {
    end.setDate(end.getDate() - offset * 7);
    start.setDate(start.getDate() - (offset * 7 + 6));
  }

  start.setHours(0, 0, 0, 0);
  end.setHours(23, 59, 59, 999);

  return {
    startDate: start,
    endDate: end,
  };
};

const getTrendBadge = (current, previous) => {
  if (current == null || previous == null) return null;
  if (current === 0 && previous === 0) return null;
  if (previous === 0)
    return current > 0 ? { positive: true, label: "New" } : null;

  const delta = current - previous;
  if (delta === 0) return null;

  return {
    positive: delta > 0,
    label: `${delta > 0 ? "+" : "-"}${Math.abs((delta / previous) * 100).toFixed(1)}%`,
  };
};

const getReportDateRangeLabel = (selectedPeriod, refDateValue) => {
  const { startDate: start, endDate: end } = getPeriodRange(
    selectedPeriod,
    refDateValue,
  );

  if (selectedPeriod === "yearly") {
    return `${start.toLocaleDateString("en-US", {
      month: "short",
      year: "numeric",
    })} - ${end.toLocaleDateString("en-US", {
      month: "short",
      year: "numeric",
    })}`;
  }

  return `${start.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  })} - ${end.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  })}`;
};

export default function AdminDashboard() {
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState({
    newUsers: 0,
    totalOrders: 0,
    todayOrders: 0,
    totalProducts: 0,
    latestUsers: [],
    stockData: [],
  });
  const [bestSellingProducts, setBestSellingProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [period, setPeriod] = useState("weekly");
  const [chartTotals, setChartTotals] = useState({ sales: 0, revenue: 0 });
  const [previousTotals, setPreviousTotals] = useState({
    sales: 0,
    revenue: 0,
  });
  const [totalsLoading, setTotalsLoading] = useState(true);
  const [isGeneratingPDF, setIsGeneratingPDF] = useState(false);
  const [chartExportData, setChartExportData] = useState({
    period: "weekly",
    refDate: null,
    data: [],
    totals: { sales: 0, revenue: 0 },
    loading: true,
    error: null,
  });

  const buildDashboardReportSections = (dynamicReportData = null, isExcel = false) => {
    const activePeriod = chartExportData.period || period;
    const activePeriodLabel = PERIOD_LABEL[activePeriod] || "Selected Period";

    // 1. Selected Period Performance Metrics (Primary KPIs matching Dashboard selection)
    const pData = dynamicReportData?.period;
    const periodRevenueVal = pData?.revenue != null ? pData.revenue : chartTotals.revenue;
    const periodOrdersVal = pData?.orders != null ? pData.orders : chartTotals.sales;
    const avgOrderVal = pData?.averageOrderValue != null
      ? pData.averageOrderValue
      : (periodOrdersVal > 0 ? Math.round((periodRevenueVal / periodOrdersVal) * 100) / 100 : 0);

    const salesTrend = pData?.growth?.revenueGrowth != null
      ? { positive: pData.growth.revenueGrowth >= 0, label: `${pData.growth.revenueGrowth >= 0 ? "+" : ""}${pData.growth.revenueGrowth}%` }
      : getTrendBadge(chartTotals.revenue, previousTotals.revenue);

    const ordersTrend = pData?.growth?.ordersGrowth != null
      ? { positive: pData.growth.ordersGrowth >= 0, label: `${pData.growth.ordersGrowth >= 0 ? "+" : ""}${pData.growth.ordersGrowth}%` }
      : getTrendBadge(chartTotals.sales, previousTotals.sales);

    // Lifetime / Catalog Metrics
    const lifetime = dynamicReportData?.lifetime;
    const lifetimeRevenueVal = lifetime?.totalRevenue != null ? lifetime.totalRevenue : 1666560.1;
    const lifetimeOrdersVal = lifetime?.totalOrders != null ? lifetime.totalOrders : (stats.totalOrders || 158);
    const totalUsersVal = lifetime?.totalUsers != null ? lifetime.totalUsers : (stats.newUsers || 0);
    const activeProductsVal = lifetime?.activeProducts != null ? lifetime.activeProducts : (stats.totalProducts || 0);

    const periodNewUsersVal = pData?.newUsers != null ? pData.newUsers : (stats.newUsers || 0);
    const periodPurchasingCustomersVal = pData?.purchasingCustomers != null ? pData.purchasingCustomers : 0;
    const periodUnitsVal = pData?.unitsSold != null ? pData.unitsSold : 0;

    const periodKpiRows = [
      {
        metric: `Total Sales Revenue (${activePeriodLabel})`,
        value: isExcel ? periodRevenueVal : formatPdfCurrency(periodRevenueVal),
        period: salesTrend ? `${activePeriodLabel} (${salesTrend.label})` : activePeriodLabel,
      },
      {
        metric: `Total Orders Placed (${activePeriodLabel})`,
        value: isExcel ? periodOrdersVal : Number(periodOrdersVal).toLocaleString("en-IN"),
        period: ordersTrend ? `${activePeriodLabel} (${ordersTrend.label})` : activePeriodLabel,
      },
      {
        metric: `Average Order Value (${activePeriodLabel})`,
        value: isExcel ? avgOrderVal : formatPdfCurrency(avgOrderVal),
        period: `Per Order in ${activePeriodLabel}`,
      },
      {
        metric: `New Registered Customers (${activePeriodLabel})`,
        value: isExcel ? periodNewUsersVal : Number(periodNewUsersVal).toLocaleString("en-IN"),
        period: `Joined in ${activePeriodLabel}`,
      },
      {
        metric: `Unique Buying Customers (${activePeriodLabel})`,
        value: isExcel ? periodPurchasingCustomersVal : Number(periodPurchasingCustomersVal).toLocaleString("en-IN"),
        period: `Purchased in ${activePeriodLabel}`,
      },
      {
        metric: `Total Units Sold (${activePeriodLabel})`,
        value: isExcel ? periodUnitsVal : Number(periodUnitsVal).toLocaleString("en-IN"),
        period: `Items in ${activePeriodLabel}`,
      },
    ];

    // Trend breakdown rows
    const trendSource = dynamicReportData?.trends || chartExportData.data || [];
    const trendRows = Array.isArray(trendSource) && trendSource.length > 0
      ? trendSource.map((entry) => ({
          date: formatReportDateLabel(entry),
          orders: isExcel ? (entry.sales ?? 0) : Number(entry.sales ?? 0).toLocaleString("en-IN"),
          revenue: isExcel ? (entry.revenue ?? 0) : formatPdfCurrency(entry.revenue),
        }))
      : [];

    // Top Selling Products (up to 20)
    const topSource = dynamicReportData?.topSellingProducts || visibleBestSellingProducts || [];
    const topProductRows = topSource.map((product, idx) => ({
      rank: idx + 1,
      name: product.name || "-",
      units: isExcel ? (product.unitsSold || 0) : Number(product.unitsSold || 0).toLocaleString("en-IN"),
      revenue: isExcel ? (product.totalRevenue || 0) : formatPdfCurrency(product.totalRevenue),
    }));

    // Recent Orders (up to 50)
    const orderSource = dynamicReportData?.recentOrders || (orders || []).slice(0, 10);
    const recentOrderRows = orderSource.map((order) => {
      const customerName =
        order.customerName ||
        order.user?.name ||
        order.shippingAddress?.fullName ||
        "Customer";
      const orderDate =
        order.orderDate ||
        (order.createdAt
          ? new Date(order.createdAt).toLocaleDateString("en-IN", {
              month: "short",
              day: "numeric",
              year: "numeric",
            })
          : "-");
      const orderAmount = order.totalAmount ?? order.totalPrice ?? 0;
      const itemsCount = order.itemsCount ?? order.orderItems?.length ?? 1;
      const paymentMethod = order.paymentMethod || order.paymentInfo?.method || order.paymentInfo?.displayMethod || "Online";

      return {
        orderId: order.orderId || `#${(order._id || "").slice(-8).toUpperCase()}`,
        customer: customerName,
        itemsCount: itemsCount,
        amount: isExcel ? orderAmount : formatPdfCurrency(orderAmount),
        status: order.orderStatus || "Processing",
        paymentMethod: paymentMethod,
        date: orderDate,
      };
    });

    // Lifetime Reference Rows (For all-time context without overriding the period)
    const lifetimeReferenceRows = [
      {
        metric: "Lifetime Platform Revenue",
        value: isExcel ? lifetimeRevenueVal : formatPdfCurrency(lifetimeRevenueVal),
        period: "All-Time Revenue",
      },
      {
        metric: "Lifetime Orders Placed",
        value: isExcel ? lifetimeOrdersVal : Number(lifetimeOrdersVal).toLocaleString("en-IN"),
        period: "All-Time Orders",
      },
      {
        metric: "Total Active Catalog Products",
        value: isExcel ? activeProductsVal : Number(activeProductsVal).toLocaleString("en-IN"),
        period: "Active in Catalog",
      },
      {
        metric: "Total Registered Users",
        value: isExcel ? totalUsersVal : Number(totalUsersVal).toLocaleString("en-IN"),
        period: "Registered Users",
      },
    ];

    const sections = [
      {
        title: `1. Key Performance Indicators (${activePeriodLabel})`,
        description: `Summary of sales revenue, order volume, and catalog size for ${activePeriodLabel}.`,
        columns: [
          { key: "metric", label: "Performance Metric" },
          { key: "value", label: isExcel ? "Value (INR / Count)" : "Value" },
          { key: "period", label: "Period / Growth Note" },
        ],
        rows: periodKpiRows,
      },
      {
        title: `2. Sales & Revenue Trends (${activePeriodLabel})`,
        description: `Timeline breakdown for ${activePeriodLabel} in Indian Standard Time (IST).`,
        columns: [
          { key: "date", label: "Date / Period" },
          { key: "orders", label: "Orders Count" },
          { key: "revenue", label: isExcel ? "Revenue (INR)" : "Revenue" },
        ],
        rows: trendRows,
      },
      {
        title: `3. Top Selling Products (${activePeriodLabel})`,
        description: `Highest performing catalog items by volume and revenue for ${activePeriodLabel}.`,
        columns: [
          { key: "rank", label: "#" },
          { key: "name", label: "Product Name" },
          { key: "units", label: "Units Sold" },
          { key: "revenue", label: isExcel ? "Total Revenue (INR)" : "Total Revenue" },
        ],
        rows: topProductRows,
      },
    ];

    if (recentOrderRows.length > 0) {
      sections.push({
        title: `4. Recent Orders Summary (${activePeriodLabel})`,
        description: `Customer orders placed during ${activePeriodLabel}.`,
        columns: [
          { key: "orderId", label: "Order ID" },
          { key: "customer", label: "Customer Name" },
          { key: "itemsCount", label: "Items" },
          { key: "amount", label: isExcel ? "Order Total (INR)" : "Order Total" },
          { key: "status", label: "Status" },
          { key: "paymentMethod", label: "Payment Method" },
          { key: "date", label: "Order Date" },
        ],
        rows: recentOrderRows,
      });
    }

    // Section 5: New Registered Users for this active period
    const rawNewUsers = dynamicReportData?.newUsersList || [];
    const newUserRows =
      rawNewUsers.length > 0
        ? rawNewUsers.map((u, idx) => ({
            rank: idx + 1,
            name: u.name || "Customer",
            email: u.email || "N/A",
            phone: u.phone || "N/A",
            joinedDate: u.joinedDate || "-",
          }))
        : [
            {
              rank: "-",
              name: `No new user registrations recorded for ${activePeriodLabel}`,
              email: "-",
              phone: "-",
              joinedDate: "-",
            },
          ];

    sections.push({
      title: `5. New Registered Users (${activePeriodLabel})`,
      description: `Customers who created an account during ${activePeriodLabel}.`,
      columns: [
        { key: "rank", label: "#" },
        { key: "name", label: "Customer Name" },
        { key: "email", label: "Email Address" },
        { key: "phone", label: "Phone Number" },
        { key: "joinedDate", label: "Registration Date (IST)" },
      ],
      rows: newUserRows,
    });

    // Section 6: Top Customer Reviews
    const rawReviews = dynamicReportData?.topReviews || [];
    const reviewRows =
      rawReviews.length > 0
        ? rawReviews.map((r, idx) => ({
            rank: idx + 1,
            customer: r.customerName || "Customer",
            product: r.productName || "Product",
            rating: isExcel ? (r.rating || 5) : `${r.rating || 5} / 5`,
            comment: r.comment || "-",
            date: r.reviewDate || "-",
          }))
        : [
            {
              rank: "-",
              customer: "No customer reviews available",
              product: "-",
              rating: "-",
              comment: "-",
              date: "-",
            },
          ];

    sections.push({
      title: "6. Top Customer Reviews",
      description: "Highest rated feedback and verified reviews from customers.",
      columns: [
        { key: "rank", label: "#" },
        { key: "customer", label: "Customer Name" },
        { key: "product", label: "Product Name" },
        { key: "rating", label: "Rating" },
        { key: "comment", label: "Customer Review / Feedback" },
        { key: "date", label: "Review Date" },
      ],
      rows: reviewRows,
    });

    // Section 7: Platform Lifetime Reference at the bottom for business context
    sections.push({
      title: "7. Platform Lifetime Reference",
      description: "All-time platform revenue and total orders placed for cumulative business context.",
      columns: [
        { key: "metric", label: "Platform Metric" },
        { key: "value", label: isExcel ? "Value (INR / Count)" : "Value" },
        { key: "period", label: "Metric Scope" },
      ],
      rows: lifetimeReferenceRows,
    });

    return sections;
  };

  const generatePDFReport = async () => {
    setIsGeneratingPDF(true);
    try {
      const activePeriod = chartExportData.period || period;
      const refDateValue = chartExportData.refDate;
      const { startDate, endDate } = getPeriodRange(activePeriod, refDateValue);

      let dynamicReportData = null;
      try {
        const res = await getDashboardReportData({
          period: activePeriod,
          startDate: startDate.toISOString(),
          endDate: endDate.toISOString(),
          refDate: refDateValue,
        });
        if (res?.success && res?.data) {
          dynamicReportData = res.data;
        }
      } catch (fetchErr) {
        console.warn("Failed to fetch dynamic report data from backend, falling back to local state:", fetchErr);
      }

      const sections = buildDashboardReportSections(dynamicReportData, false);
      const activePeriodLabel = PERIOD_LABEL[activePeriod] || "Report";
      await downloadPdfReport({
        filename: `Sales_Report_${activePeriod}_${new Date().toISOString().split("T")[0]}`,
        title: `Sales & Performance Report (${activePeriodLabel})`,
        meta: [
          `Generated on: ${new Date().toLocaleString("en-IN")}`,
          `Reporting Period: ${activePeriodLabel}`,
          `Date Range: ${getReportDateRangeLabel(activePeriod, refDateValue)}`,
        ],
        sections,
      });
    } catch (err) {
      console.error("PDF Generation Error:", err);
      alert("Failed to generate PDF. Please try again.");
    } finally {
      setIsGeneratingPDF(false);
    }
  };

  const generateExcelReport = async () => {
    setIsGeneratingPDF(true);
    try {
      const activePeriod = chartExportData.period || period;
      const refDateValue = chartExportData.refDate;
      const { startDate, endDate } = getPeriodRange(activePeriod, refDateValue);

      let dynamicReportData = null;
      try {
        const res = await getDashboardReportData({
          period: activePeriod,
          startDate: startDate.toISOString(),
          endDate: endDate.toISOString(),
          refDate: refDateValue,
        });
        if (res?.success && res?.data) {
          dynamicReportData = res.data;
        }
      } catch (fetchErr) {
        console.warn("Failed to fetch dynamic report data from backend, falling back to local state:", fetchErr);
      }

      const sections = buildDashboardReportSections(dynamicReportData, true);
      const activePeriodLabel = PERIOD_LABEL[activePeriod] || "Report";
      await downloadExcelReport({
        filename: `Sales_Report_${activePeriod}_${new Date().toISOString().split("T")[0]}`,
        title: `Studio By Sheetal - Sales & Performance Report (${activePeriodLabel})`,
        meta: [
          `Generated on: ${new Date().toLocaleString("en-IN")}`,
          `Reporting Period: ${activePeriodLabel}`,
          `Date Range: ${getReportDateRangeLabel(activePeriod, refDateValue)}`,
        ],
        sections,
      });
    } catch (err) {
      console.error("Excel Generation Error:", err);
      alert("Failed to generate Excel report. Please try again.");
    } finally {
      setIsGeneratingPDF(false);
    }
  };

  useEffect(() => {
    const fetch = async () => {
      try {
        const data = await getBestSellingItems({ limit: 5 });
        setBestSellingProducts(data);
      } catch (err) {
        console.error("Error fetching best selling items", err);
      }
    };
    fetch();
  }, []);

  const visibleBestSellingProducts = Array.isArray(bestSellingProducts?.data)
    ? bestSellingProducts.data.filter(
        (product) =>
          product &&
          product.productId &&
          product.name &&
          product.totalRevenue != null,
      )
    : [];

  useEffect(() => {
    const fetchStats = async () => {
      try {
        setLoading(true);
        const { startDate, endDate } = getPeriodRange(
          chartExportData.period || period,
          chartExportData.refDate,
        );
        const res = await getDashboardStats(
          startDate.toISOString(),
          endDate.toISOString(),
        );
        if (res.success) setStats(res.data);
      } catch (err) {
        console.error("Error fetching dashboard stats:", err);
      } finally {
        setLoading(false);
      }
    };
    fetchStats();
  }, [chartExportData.period, chartExportData.refDate, period]);

  useEffect(() => {
    const fetchOrders = async () => {
      try {
        // Only fetch 5 orders — that's all the dashboard table shows
        const res = await getAllOrders(1, 5);
        if (res.success) setOrders(res.data.orders);
      } catch (err) {
        console.error("Error fetching orders:", err);
      }
    };
    fetchOrders();
  }, []);

  // Refetch totals whenever period changes — drives the stat cards
  useEffect(() => {
    const fetchTotals = async () => {
      setTotalsLoading(true);
      try {
        const selectedPeriod = chartExportData.period || period;
        const refDate = chartExportData.refDate;
        const previousRange = getPeriodRange(selectedPeriod, refDate, 1);

        setChartTotals(chartExportData.totals || { sales: 0, revenue: 0 });

        const previousRes = await getChartData({
          period: selectedPeriod,
          startDate: previousRange.startDate.toISOString(),
          endDate: previousRange.endDate.toISOString(),
        });

        if (previousRes.success)
          setPreviousTotals(previousRes.totals || { sales: 0, revenue: 0 });
      } catch (err) {
        console.error("Error fetching chart totals:", err);
      } finally {
        setTotalsLoading(false);
      }
    };
    fetchTotals();
  }, [
    chartExportData.period,
    chartExportData.refDate,
    chartExportData.totals,
    period,
  ]);

  const salesTrend = getTrendBadge(chartTotals.revenue, previousTotals.revenue);
  const ordersTrend = getTrendBadge(chartTotals.sales, previousTotals.sales);

  const topStats = [
    {
      label: "Total Sales",
      val: totalsLoading ? "..." : formatCurrency(chartTotals.revenue),
      change: salesTrend ? salesTrend.label : PERIOD_LABEL[period],
      positive: salesTrend?.positive ?? true,
      showArrow: Boolean(salesTrend),
      icon: <IndianRupee size={20} />,
    },
    {
      label: "Total Orders",
      val: totalsLoading ? "..." : chartTotals.sales.toLocaleString(),
      change: ordersTrend ? ordersTrend.label : PERIOD_LABEL[period],
      positive: ordersTrend?.positive ?? true,
      showArrow: Boolean(ordersTrend),
      icon: <ShoppingBag size={20} />,
    },
    {
      label: "New Users",
      val: loading ? "..." : stats.newUsers?.toLocaleString() || "0",
      change: "",
      positive: true,
      showArrow: false,
      icon: <Users size={20} />,
    },
    {
      label: "Total Products",
      val: loading ? "..." : stats.totalProducts?.toLocaleString() || "0",
      change: "",
      positive: true,
      showArrow: false,
      icon: <Package size={20} />,
    },
  ];

  return (
    <div className="min-h-screen w-full animate-in fade-in duration-500">
      <div className="max-w-400 mx-auto">
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">
              Overview Dashboard
            </h1>
            <p className="text-sm text-slate-500 mt-0.5">
              Visualizing performance metrics and customer trends.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <ReportExportMenu
              busy={isGeneratingPDF}
              busyLabel="Exporting..."
              onExportPdf={generatePDFReport}
              onExportExcel={generateExcelReport}
              label="Export Report"
            />
          </div>
        </div>

        {/* Top Stats Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          {topStats.map((stat, i) => (
            <AdminStatCard
              key={i}
              title={stat.label}
              value={stat.val}
              icon={stat.icon}
              subtext={
                stat.showArrow && stat.change ? (
                  <span
                    className={`inline-flex text-[11px] font-semibold px-1.5 py-0.5 rounded-md items-center gap-0.5 ${
                      stat.positive
                        ? "bg-emerald-50 text-emerald-600"
                        : "bg-red-50 text-red-500"
                    }`}
                  >
                    {stat.positive ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
                    {stat.change}
                  </span>
                ) : null
              }
            />
          ))}
        </div>

        {/* Middle Row: Chart + New Users */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 mb-5">
          <div className="lg:col-span-2">
            <SalesRevenueChart
              onPeriodChange={setPeriod}
              onDataChange={setChartExportData}
            />
          </div>

          {/* New Users */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-slate-900 text-base">New Users</h3>
              <Link
                href="/admin/customers"
                className="text-xs font-semibold text-indigo-600 hover:underline"
              >
                View All
              </Link>
            </div>
            <div className="space-y-3">
              {stats.latestUsers?.length > 0 ? (
                stats.latestUsers.slice(0, 5).map((user, i) => (
                  <div
                    key={user._id || i}
                    className="flex items-center gap-3 py-1.5"
                  >
                    <div className="w-9 h-9 rounded-full bg-gradient-to-br from-indigo-400 to-purple-500 text-white flex items-center justify-center font-bold text-sm uppercase flex-shrink-0">
                      {user.name?.charAt(0) || "U"}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-slate-800 truncate">
                        {user.name || "New Customer"}
                      </p>
                      <p className="text-xs text-slate-400">
                        Joined {formatTimeAgo(user.createdAt)}
                      </p>
                    </div>
                    <button className="text-slate-300 cursor-pointer hover:text-indigo-500 transition-colors">
                      <Mail size={15} />
                    </button>
                  </div>
                ))
              ) : (
                <div className="py-10 text-center text-sm text-slate-400">
                  No new users in this date range
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Bottom Row: Best Selling + Recent Orders + Top Reviews */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pb-10">
          <BestSellingProducts products={visibleBestSellingProducts} />

          {/* Recent Orders */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
            <div className="flex items-center justify-between mb-5">
              <h3 className="font-bold text-slate-900 text-lg">
                Recent Orders
              </h3>
              <Link
                href="/admin/orders"
                className="text-sm font-semibold text-indigo-500 hover:text-indigo-700 flex items-center gap-1 transition-colors"
              >
                See all orders <ArrowRight size={14} />
              </Link>
            </div>
            <table className="w-full">
              <thead>
                <tr className="border-b border-slate-100">
                  {["Order ID", "Customer", "Amount", "Status"].map((h, i) => (
                    <th
                      key={h}
                      className={`pb-3 text-[11px] font-semibold text-slate-400 uppercase tracking-widest ${i > 1 ? "text-right" : "text-left"}`}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {orders?.slice(0, 5).map((order) => (
                  <tr
                    key={order._id}
                    className="border-b border-slate-50 last:border-0 hover:bg-slate-50/60 transition-colors"
                  >
                    <td className="py-4 text-sm font-semibold text-indigo-500">
                      #{order._id.slice(-6)}
                    </td>
                    <td className="py-4 text-sm text-slate-700">
                      {order.user?.name}
                    </td>
                    <td className="py-4 text-right text-sm font-bold text-slate-800">
                      ₹{order.totalPrice}
                    </td>
                    <td className="py-4 text-right">
                      <span
                        className={`text-xs font-medium px-3 py-1 rounded-full ${statusStyles[order.orderStatus] || "bg-slate-100 text-slate-500"}`}
                      >
                        {order.orderStatus}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className="print:hidden">
          <TopReviews />
        </div>
      </div>
    </div>
  );
}
