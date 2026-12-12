import { describe, expect, test } from "bun:test";
import { detectChart } from "./detector";

describe("detectChart", () => {
  test("returns null when rows.length < 2 or columns.length < 2", () => {
    expect(detectChart(["cabang", "omzet"], [{ cabang: "Jakarta", omzet: 100 }])).toBeNull();
    expect(detectChart(["total_omzet"], [{ total_omzet: 500 }, { total_omzet: 600 }])).toBeNull();
    expect(detectChart([], [])).toBeNull();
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
      detectChart(["cabang", "omzet"], [{ cabang: "Jakarta", omzet: 100 }], "pie chart")
    ).toBeNull();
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
});
