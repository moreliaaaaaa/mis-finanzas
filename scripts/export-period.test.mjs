import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { readFileSync } from "node:fs";

const bundle = await build({
  stdin: {
    contents: `export { calcularBalanceReporte, obtenerDatosPeriodoActual, obtenerDatosPeriodoHistorico } from './src/js/modules/export.js';
      export { generarHTMLReportePDF } from './src/js/modules/report-pdf.js';`,
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  format: "esm",
  platform: "browser",
  plugins: [{
    name: "export-period-adapters",
    setup(builder) {
      builder.onResolve({ filter: /\.(?:html\?raw|css\?inline)$/ }, ({ path }) => ({
        path,
        namespace: "test-assets",
      }));
      builder.onLoad({ filter: /.*/, namespace: "test-assets" }, ({ path }) => ({
        contents: `export default ${JSON.stringify(path.endsWith(".html?raw")
          ? readFileSync("src/templates/report-pdf.html", "utf8")
          : readFileSync("src/styles/report-pdf.css", "utf8"))};`,
        loader: "js",
      }));
      builder.onResolve({ filter: /(?:ui|constants|utils)\.js$/ }, ({ path }) => ({ path, namespace: "test" }));
      builder.onLoad({ filter: /.*/, namespace: "test" }, ({ path }) => ({
        contents: path.endsWith("constants.js")
          ? "export const CATEGORIAS = { ingreso: [], egreso: [] }; export const MENSAJES = { error: { noHayDatos: '' }, success: { descargar: '' } };"
          : path.endsWith("utils.js")
            ? "export const escapeHTML = value => String(value ?? ''); export const formatMoneda = value => String(value); export const formatearFechaTexto = value => value; export const obtenerFechaHoy = () => '2026-09-14';"
            : "export const mostrarToast = () => {};",
        loader: "js",
      }));
    },
  }],
});

const api = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64"));

test("las exportaciones seleccionan solo el periodo actual", () => {
  const state = {
    periodDay: 5,
    currentPeriodStart: "2026-09-06",
    currentPeriodEnd: "2026-10-05",
    transactions: [
      { id: "actual", fecha: "2026-09-14" },
      { id: "anterior", fecha: "2026-09-05" },
      { id: "siguiente", fecha: "2026-10-06" },
    ],
    savingsTransfers: [
      { id: "transferencia-actual", fecha: "2026-09-20" },
      { id: "transferencia-anterior", fecha: "2026-09-05" },
    ],
  };

  const result = api.obtenerDatosPeriodoActual(state, new Date(2026, 8, 14));

  assert.deepEqual(result.transactions.map(({ id }) => id), ["actual"]);
  assert.deepEqual(result.savingsTransfers.map(({ id }) => id), ["transferencia-actual"]);
});

test("la exportacion historica usa la instantanea del cierre", () => {
  const entry = {
    start: "2026-08-06",
    end: "2026-09-05",
    transactions: [{ id: "cerrado", fecha: "2026-09-01" }],
    savingsTransfers: [{ id: "transferencia-cerrada", fecha: "2026-09-05" }],
  };
  const state = {
    transactions: [{ id: "actual", fecha: "2026-09-14" }],
    savingsTransfers: [],
  };

  const result = api.obtenerDatosPeriodoHistorico(entry, state);

  assert.deepEqual(result.transactions.map(({ id }) => id), ["cerrado"]);
  assert.deepEqual(result.savingsTransfers.map(({ id }) => id), ["transferencia-cerrada"]);
});

test("el balance del reporte incluye las transferencias desde ahorro sin sumarlas a ingresos", () => {
  const savingsTransfers = [{ fecha: "2026-12-02", monto: 94000, detalle: "Gasto no especificado" }];
  const balance = api.calcularBalanceReporte(526500, 579000, savingsTransfers);
  assert.equal(balance, 41500);
  assert.equal(api.calcularBalanceReporte(526500, 579000, []), -52500);

  const report = api.generarHTMLReportePDF({
    start: "2026-11-05",
    end: "2026-12-04",
    transactions: [],
    savingsTransfers,
    totalIngresos: 526500,
    totalEgresos: 579000,
    balance,
  });
  assert.match(report, /Balance Neto[\s\S]*41500/);
  assert.match(report, /Incluye 94000 transferidos desde ahorros; no cuentan como ingresos/);
});
