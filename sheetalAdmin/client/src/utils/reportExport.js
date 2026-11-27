const sanitizeCell = (value) => {
  if (value == null) return "";
  return String(value).replace(/"/g, '""');
};

const buildCsvContent = (columns, rows) => {
  const header = columns.map((column) => `"${sanitizeCell(column.label)}"`).join(",");
  const body = rows
    .map((row) =>
      columns
        .map((column) => `"${sanitizeCell(row[column.key])}"`)
        .join(","),
    )
    .join("\n");

  return `${header}\n${body}`;
};

const buildMultiSectionCsvContent = ({ title, meta = [], sections = [] }) => {
  const lines = [];

  if (title) {
    lines.push(`"${sanitizeCell(title)}"`);
  }

  if (Array.isArray(meta) && meta.length > 0) {
    meta.forEach((item) => {
      if (item) lines.push(`"${sanitizeCell(item)}"`);
    });
  }

  if (title || (meta && meta.length > 0)) {
    lines.push(""); // empty row after title/meta block
  }

  sections.forEach((section, idx) => {
    if (!section) return;

    if (section.title) {
      lines.push(`"${sanitizeCell(section.title.toUpperCase())}"`);
    }
    if (section.description) {
      lines.push(`"${sanitizeCell(section.description)}"`);
    }

    if (Array.isArray(section.columns) && section.columns.length > 0) {
      const header = section.columns
        .map((col) => `"${sanitizeCell(col.label)}"`)
        .join(",");
      lines.push(header);

      if (Array.isArray(section.rows)) {
        section.rows.forEach((row) => {
          const rowLine = section.columns 
            .map((col) => `"${sanitizeCell(row[col.key] != null ? row[col.key] : "")}"`)
            .join(",");
          lines.push(rowLine);
        });
      }
    }

    // Add empty row separator between sections
    if (idx < sections.length - 1) {
      lines.push("");
    }
  });

  return lines.join("\n");
};

export const downloadCsvReport = ({ filename, title, meta, sections, columns, rows }) => {
  let csv = "";
  if (Array.isArray(sections) && sections.length > 0) {
    csv = buildMultiSectionCsvContent({ title, meta, sections });
  } else if (Array.isArray(columns) && Array.isArray(rows)) {
    const lines = [];
    if (title) lines.push(`"${sanitizeCell(title)}"`);
    if (Array.isArray(meta)) {
      meta.forEach((m) => m && lines.push(`"${sanitizeCell(m)}"`));
    }
    if (lines.length > 0) lines.push("");
    lines.push(buildCsvContent(columns, rows));
    csv = lines.join("\n");
  } else {
    csv = "";
  }

  // Prepend UTF-8 Byte Order Mark (BOM) so Microsoft Excel opens it cleanly without garbled characters
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename.endsWith(".csv") ? filename : `${filename}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

export const downloadExcelReport = async ({
  filename,
  title,
  meta = [],
  sections,
  columns,
  rows,
}) => {
  const XLSX = await import("xlsx");
  const wb = XLSX.utils.book_new();

  // Helper to calculate column widths based on maximum content length
  const autoFitColumns = (headerRow, dataRows) => {
    return headerRow.map((header, colIdx) => {
      let maxLen = String(header || "").length;
      dataRows.forEach((row) => {
        const cellVal = row[colIdx];
        if (cellVal != null) {
          const len = String(cellVal).length;
          if (len > maxLen) maxLen = len;
        }
      });
      return { wch: Math.min(Math.max(maxLen + 4, 14), 55) };
    });
  };

  if (Array.isArray(sections) && sections.length > 0) {
    // 1. Executive Summary Sheet (All sections combined on one sheet with proper widths and spacing)
    const summaryAoa = [
      [title || "Sales & Performance Report"],
      ...meta.map((m) => [m]),
      [], // blank separator
    ];

    sections.forEach((sec, sIdx) => {
      if (!sec) return;
      if (sec.title) summaryAoa.push([sec.title.toUpperCase()]);
      if (sec.description) summaryAoa.push([sec.description]);

      const secCols = Array.isArray(sec.columns) ? sec.columns : [];
      const header = secCols.map((c) => c.label);
      summaryAoa.push(header);

      (sec.rows || []).forEach((row) => {
        summaryAoa.push(secCols.map((c) => (row[c.key] != null ? row[c.key] : "")));
      });

      if (sIdx < sections.length - 1) {
        summaryAoa.push([]); // blank row between sections
      }
    });

    const wsSummary = XLSX.utils.aoa_to_sheet(summaryAoa);
    wsSummary["!cols"] = [
      { wch: 34 },
      { wch: 26 },
      { wch: 28 },
      { wch: 22 },
      { wch: 20 },
      { wch: 20 },
    ];
    XLSX.utils.book_append_sheet(wb, wsSummary, "Executive Summary");

    // 2. Individual Dedicated Tabs for focused tabular analysis
    const defaultTabNames = [
      "KPI Summary",
      "Sales Trends",
      "Top Products",
      "Recent Orders",
      "New Users",
      "Top Reviews",
      "Lifetime Highlights",
    ];

    const usedSheetNames = new Set(["Executive Summary".toLowerCase()]);

    sections.forEach((sec, idx) => {
      if (!sec) return;
      const cleanTitle = (sec.title || "")
        .replace(/[\\/?*:[\]]/g, "")
        .replace(/^\d+\.\s*/, "")
        .trim();
      let baseSheetName =
        cleanTitle.slice(0, 28) || defaultTabNames[idx] || `Section ${idx + 1}`;
      let sheetName = baseSheetName;
      let counter = 1;
      while (usedSheetNames.has(sheetName.toLowerCase())) {
        sheetName = `${baseSheetName.slice(0, 25)} (${counter++})`;
      }
      usedSheetNames.add(sheetName.toLowerCase());

      const sheetAoa = [
        [sec.title],
        ...(sec.description ? [[sec.description]] : []),
        ...meta.map((m) => [m]),
        [],
      ];

      const secCols = Array.isArray(sec.columns) ? sec.columns : [];
      const header = secCols.map((c) => c.label);
      sheetAoa.push(header);

      const dataRows = (sec.rows || []).map((row) =>
        secCols.map((c) => (row[c.key] != null ? row[c.key] : ""))
      );
      sheetAoa.push(...dataRows);

      const ws = XLSX.utils.aoa_to_sheet(sheetAoa);
      ws["!cols"] = autoFitColumns(header, dataRows);

      XLSX.utils.book_append_sheet(wb, ws, sheetName);
    });
  } else if (Array.isArray(columns) && Array.isArray(rows)) {
    // Single table fallback
    const sheetAoa = [];
    if (title) sheetAoa.push([title]);
    if (Array.isArray(meta)) {
      meta.forEach((m) => m && sheetAoa.push([m]));
    }
    if (title || (meta && meta.length > 0)) sheetAoa.push([]);

    const header = columns.map((c) => c.label);
    sheetAoa.push(header);

    const dataRows = rows.map((row) =>
      columns.map((c) => (row[c.key] != null ? row[c.key] : ""))
    );
    sheetAoa.push(...dataRows);

    const ws = XLSX.utils.aoa_to_sheet(sheetAoa);
    ws["!cols"] = autoFitColumns(header, dataRows);

    XLSX.utils.book_append_sheet(wb, ws, "Report Data");
  }

  const finalFilename = filename.endsWith(".xlsx") ? filename : `${filename}.xlsx`;
  XLSX.writeFile(wb, finalFilename);
};

export const downloadPdfReport = async ({
  filename,
  title,
  meta = [],
  sections,
  columns,
  rows,
}) => {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);

  const doc = new jsPDF("p", "pt", "a4");
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  // Document Title
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.setTextColor(15, 23, 42); // slate-900
  doc.text(title || "Report", 40, 48);

  // Decorative Accent Bar
  doc.setDrawColor(203, 213, 225); // slate-300
  doc.setLineWidth(1);
  doc.line(40, 56, pageWidth - 40, 56);

  // Metadata block
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139); // slate-500
  let currentY = 72;
  if (Array.isArray(meta)) {
    meta.forEach((line) => {
      if (!line) return;
      doc.text(String(line), 40, currentY);
      currentY += 14;
    });
  }

  currentY += 6;

  // Render multi-section tables if provided
  if (Array.isArray(sections) && sections.length > 0) {
    sections.forEach((section) => {
      if (!section) return;

      // Check if we need a page break before starting this section
      if (currentY > pageHeight - 110) {
        doc.addPage();
        currentY = 44;
      }

      // Section Title
      if (section.title) {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(11);
        doc.setTextColor(30, 41, 59); // slate-800
        doc.text(String(section.title), 40, currentY);
        currentY += 14;
      }

      // Optional Section Description
      if (section.description) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.5);
        doc.setTextColor(100, 116, 139);
        doc.text(String(section.description), 40, currentY);
        currentY += 12;
      }

      const secCols = Array.isArray(section.columns) ? section.columns : [];
      const secRows = Array.isArray(section.rows) ? section.rows : [];

      autoTable(doc, {
        startY: currentY,
        margin: { left: 40, right: 40 },
        head: [secCols.map((c) => c.label)],
        body: secRows.map((row) =>
          secCols.map((c) => (row[c.key] != null ? String(row[c.key]) : "-"))
        ),
        theme: "striped",
        headStyles: {
          fillColor: [30, 41, 59], // dark slate
          textColor: [255, 255, 255],
          fontStyle: "bold",
          fontSize: 8.5,
          cellPadding: { top: 5, bottom: 5, left: 7, right: 7 },
        },
        bodyStyles: {
          fontSize: 8,
          textColor: [51, 65, 85],
          cellPadding: { top: 4.5, bottom: 4.5, left: 7, right: 7 },
        },
        alternateRowStyles: {
          fillColor: [248, 250, 252],
        },
        styles: {
          overflow: "linebreak",
        },
      });

      currentY = doc.lastAutoTable.finalY + 20;
    });
  } else if (Array.isArray(columns) && Array.isArray(rows)) {
    // Single table fallback
    autoTable(doc, {
      startY: currentY + 4,
      margin: { left: 40, right: 40 },
      head: [columns.map((column) => column.label)],
      body: rows.map((row) =>
        columns.map((column) => (row[column.key] != null ? String(row[column.key]) : "-"))
      ),
      theme: "striped",
      headStyles: {
        fillColor: [30, 41, 59],
        textColor: [255, 255, 255],
        fontStyle: "bold",
        fontSize: 8.5,
        cellPadding: { top: 5, bottom: 5, left: 7, right: 7 },
      },
      bodyStyles: {
        fontSize: 8,
        textColor: [51, 65, 85],
        cellPadding: { top: 4.5, bottom: 4.5, left: 7, right: 7 },
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252],
      },
    });
  }

  // Footer: Page Numbering across all pages
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184); // slate-400
    doc.text(
      `Studio By Sheetal  •  Page ${i} of ${totalPages}`,
      pageWidth / 2,
      pageHeight - 20,
      { align: "center" }
    );
  }

  doc.save(filename.endsWith(".pdf") ? filename : `${filename}.pdf`);
};
