import ExcelJS from "exceljs";

function slugifyFilename(input: string): string {
  const cleaned = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return cleaned || "csap-dwh-export";
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function rasterizeSvgToDataUrl(
  svgElement: SVGSVGElement,
  format: "png" | "jpeg",
  scale = 2
): Promise<string> {
  const rect = svgElement.getBoundingClientRect();
  const viewBox = svgElement.viewBox?.baseVal;
  const width = Math.max(1, Math.round(rect.width || viewBox?.width || 640));
  const height = Math.max(1, Math.round(rect.height || viewBox?.height || 320));

  const cloned = svgElement.cloneNode(true) as SVGSVGElement;
  cloned.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  cloned.setAttribute("width", String(width));
  cloned.setAttribute("height", String(height));

  const svgString = new XMLSerializer().serializeToString(cloned);
  const svgBlob = new Blob([svgString], {
    type: "image/svg+xml;charset=utf-8",
  });
  const svgUrl = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("Gagal merender SVG ke gambar."));
      image.src = svgUrl;
    });

    const canvas = document.createElement("canvas");
    canvas.width = width * scale;
    canvas.height = height * scale;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Canvas 2D context tidak tersedia.");
    }

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, width, height);

    const mime = format === "jpeg" ? "image/jpeg" : "image/png";
    return canvas.toDataURL(mime, 0.95);
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

export async function exportChartImage(
  chartContainer: HTMLElement | null,
  title: string,
  format: "png" | "jpeg"
): Promise<boolean> {
  if (!chartContainer) return false;
  const svg = chartContainer.querySelector("svg");
  if (!svg) return false;

  const dataUrl = await rasterizeSvgToDataUrl(svg, format, 2);
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  const ext = format === "jpeg" ? "jpg" : "png";
  downloadBlob(blob, `${slugifyFilename(title)}.${ext}`);
  return true;
}

export interface ExcelExportOptions {
  title: string;
  summary?: string;
  columns: string[];
  rows: Record<string, unknown>[];
  chartContainer?: HTMLElement | null;
}

export async function exportToExcel({
  title,
  summary,
  columns,
  rows,
  chartContainer,
}: ExcelExportOptions): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "CSAP DWH Assistant";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet("Analisis DWH");

  let currentRow = 1;
  const titleRow = sheet.getRow(currentRow);
  titleRow.getCell(1).value = title || "Laporan Analisis DWH PT CSAP";
  titleRow.getCell(1).font = { bold: true, size: 14, color: { argb: "FF0F172A" } };
  currentRow += 1;

  if (summary && summary.trim()) {
    const cleanSummary = summary.replace(/\*\*([^*]+)\*\*/g, "$1").slice(0, 500);
    const summaryRow = sheet.getRow(currentRow);
    summaryRow.getCell(1).value = cleanSummary;
    summaryRow.getCell(1).font = { size: 10, color: { argb: "FF475569" } };
    currentRow += 1;
  }

  currentRow += 1;

  // Table header
  const headerRow = sheet.getRow(currentRow);
  columns.forEach((col, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = col;
    cell.font = { bold: true, size: 10, color: { argb: "FFFFFFFF" } };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF0F172A" },
    };
    cell.alignment = { vertical: "middle", horizontal: "left" };
  });
  headerRow.height = 22;
  currentRow += 1;

  // Data rows
  rows.forEach((row) => {
    const dataRow = sheet.getRow(currentRow);
    columns.forEach((col, idx) => {
      const raw = row[col];
      const cell = dataRow.getCell(idx + 1);
      if (typeof raw === "number") {
        cell.value = raw;
      } else if (raw !== null && raw !== undefined && raw !== "" && !Number.isNaN(Number(raw)) && typeof raw !== "boolean") {
        cell.value = Number(raw);
      } else {
        cell.value = String(raw ?? "");
      }
      cell.font = { size: 10, color: { argb: "FF1E293B" } };
    });
    currentRow += 1;
  });

  // Auto-fit column widths
  columns.forEach((col, idx) => {
    let maxLen = col.length;
    for (const row of rows.slice(0, 100)) {
      const valLen = String(row[col] ?? "").length;
      if (valLen > maxLen) maxLen = valLen;
    }
    sheet.getColumn(idx + 1).width = Math.min(Math.max(maxLen + 4, 12), 40);
  });

  // Embed PNG chart image if available
  const svg = chartContainer?.querySelector("svg") ?? null;
  if (svg) {
    try {
      const pngDataUrl = await rasterizeSvgToDataUrl(svg, "png", 2);
      const base64 = pngDataUrl.replace(/^data:image\/png;base64,/, "");
      const imageId = workbook.addImage({
        base64,
        extension: "png",
      });
      const rect = svg.getBoundingClientRect();
      const imgWidth = Math.min(Math.max(Math.round(rect.width || 600), 360), 760);
      const imgHeight = Math.round(
        imgWidth * ((rect.height || 300) / Math.max(rect.width || 600, 1))
      );

      sheet.addImage(imageId, {
        tl: { col: 0, row: currentRow + 1 },
        ext: { width: imgWidth, height: Math.max(imgHeight, 220) },
      });
    } catch {
      // If SVG rasterization fails, still export the tabular Excel file cleanly
    }
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  downloadBlob(blob, `${slugifyFilename(title)}.xlsx`);
}
