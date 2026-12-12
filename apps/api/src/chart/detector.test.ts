import { describe, expect, test } from "bun:test";
import { detectChart } from "./detector";

describe("detectChart", () => {
  test("returns null when rows is empty, columns.length < 2 with multiple rows, or no numeric column", () => {
    expect(detectChart(["total_omzet"], [{ total_omzet: 500 }, { total_omzet: 600 }])).toBeNull();
    expect(detectChart([], [])).toBeNull();
  });

  test("returns kpi chart when rows.length === 1 and at least 1 numeric column exists", () => {
    expect(detectChart(["cabang", "omzet"], [{ cabang: "Jakarta", omzet: 100 }])).toEqual({
      type: "kpi",
      xKey: "cabang",
      yKey: "omzet",
      title: "omzet by cabang",
    });
    expect(detectChart(["total_omzet"], [{ total_omzet: 5000000 }])).toEqual({
      type: "kpi",
      xKey: "total_omzet",
      yKey: "total_omzet",
      title: "total_omzet",
    });
  });

  test("returns null when no numeric column exists", () => {
    const columns = ["cabang", "kota"];
    const rows = [
      { cabang: "JKT-01", kota: "Jakarta" },
      { cabang: "BDG-01", kota: "Bandung" },
    ];
    expect(detectChart(columns, rows)).toBeNull();
  });

  test("returns bar chart for categorical X and numeric Y", () => {
    const columns = ["cabang", "omzet_bersih"];
    const rows = [
      { cabang: "Jakarta", omzet_bersih: 1200000 },
      { cabang: "Bandung", omzet_bersih: 850000 },
      { cabang: "Surabaya", omzet_bersih: 950000 },
    ];
    expect(detectChart(columns, rows)).toEqual({
      type: "bar",
      xKey: "cabang",
      yKey: "omzet_bersih",
      title: "omzet_bersih by cabang",
    });
  });

  test("returns line chart when X column looks like a date/month/period", () => {
    const columns = ["bulan", "total_penjualan"];
    const rows = [
      { bulan: "2026-01", total_penjualan: 400 },
      { bulan: "2026-02", total_penjualan: 550 },
    ];
    expect(detectChart(columns, rows)).toEqual({
      type: "line",
      xKey: "bulan",
      yKey: "total_penjualan",
      title: "total_penjualan by bulan",
    });
  });

  test("handles numeric strings from database drivers", () => {
    const columns = ["periode", "net_sales"];
    const rows = [
      { periode: "2026-01", net_sales: "12500.50" },
      { periode: "2026-02", net_sales: "15000.00" },
    ];
    expect(detectChart(columns, rows)).toEqual({
      type: "line",
      xKey: "periode",
      yKey: "net_sales",
      title: "net_sales by periode",
    });
  });

  test("returns pie chart when question mentions pie/donat/donut/proporsi/persentase", () => {
    const columns = ["cabang", "omzet_bersih"];
    const rows = [
      { cabang: "Jakarta", omzet_bersih: 1200000 },
      { cabang: "Bandung", omzet_bersih: 850000 },
    ];

    for (const q of [
      "Tampilkan pie chart omzet per cabang",
      "Buat grafik DONAT omzet",
      "Show donut chart",
      "Proporsi omzet tiap cabang",
      "Persentase penjualan per cabang",
    ]) {
      expect(detectChart(columns, rows, q)).toEqual({
        type: "pie",
        xKey: "cabang",
        yKey: "omzet_bersih",
        title: "omzet_bersih by cabang",
      });
    }
  });

  test("returns null for pie keyword when data is insufficient", () => {
    expect(
      detectChart(
        ["cabang", "kota"],
        [
          { cabang: "JKT-01", kota: "Jakarta" },
          { cabang: "BDG-01", kota: "Bandung" },
        ],
        "proporsi cabang"
      )
    ).toBeNull();
  });

  test("returns stacked_bar when >= 2 numeric cols and question matches stacked/tumpuk/komposisi/aging", () => {
    const columns = ["cabang", "bucket_0_30", "bucket_31_60", "bucket_61_90"];
    const rows = [
      { cabang: "Jakarta", bucket_0_30: 100, bucket_31_60: 50, bucket_61_90: 20 },
      { cabang: "Bandung", bucket_0_30: 80, bucket_31_60: 30, bucket_61_90: 10 },
    ];
    for (const q of [
      "Tampilkan aging piutang per cabang",
      "Grafik stacked bar",
      "Komposisi piutang",
      "Diagram tumpuk penjualan",
    ]) {
      expect(detectChart(columns, rows, q)).toEqual({
        type: "stacked_bar",
        xKey: "cabang",
        yKey: "bucket_0_30",
        yKeys: ["bucket_0_30", "bucket_31_60", "bucket_61_90"],
        title: "bucket_0_30 by cabang",
      });
    }
  });

  test("returns combo when >= 2 numeric cols and question matches combo/gabungan/vs/bandingkan", () => {
    const columns = ["bulan", "omzet", "target", "margin"];
    const rows = [
      { bulan: "2026-01", omzet: 1000, target: 900, margin: 15 },
      { bulan: "2026-02", omzet: 1200, target: 1100, margin: 18 },
    ];
    for (const q of [
      "Omzet vs target per bulan",
      "Bandingkan omzet dan target",
      "Grafik combo penjualan",
      "Grafik gabungan",
    ]) {
      expect(detectChart(columns, rows, q)).toEqual({
        type: "combo",
        xKey: "bulan",
        yKey: "omzet",
        yKeys: ["omzet", "target"],
        title: "omzet by bulan",
      });
    }
  });

  test("returns area when question matches area/arsir/kumulatif", () => {
    const columns = ["bulan", "omzet"];
    const rows = [
      { bulan: "2026-01", omzet: 100 },
      { bulan: "2026-02", omzet: 250 },
    ];
    for (const q of ["Area chart omzet", "Grafik arsir bulanan", "Penjualan kumulatif"]) {
      expect(detectChart(columns, rows, q)).toEqual({
        type: "area",
        xKey: "bulan",
        yKey: "omzet",
        title: "omzet by bulan",
      });
    }
  });

  test("returns horizontal_bar when question matches horizontal/top/peringkat/ranking or avg label > 14 chars", () => {
    const columns = ["produk", "omzet"];
    const shortRows = [
      { produk: "Item A", omzet: 500 },
      { produk: "Item B", omzet: 300 },
    ];
    for (const q of [
      "Top produk terlaris",
      "Peringkat cabang",
      "Ranking penjualan",
      "Horizontal bar chart",
    ]) {
      expect(detectChart(columns, shortRows, q)).toEqual({
        type: "horizontal_bar",
        xKey: "produk",
        yKey: "omzet",
        title: "omzet by produk",
      });
    }

    const longRows = [
      { produk: "Produk Sangat Panjang Sekali Namanya", omzet: 500 },
      { produk: "Produk Lain Yang Juga Panjang Namanya", omzet: 300 },
    ];
    expect(detectChart(columns, longRows)).toEqual({
      type: "horizontal_bar",
      xKey: "produk",
      yKey: "omzet",
      title: "omzet by produk",
    });
  });
});
