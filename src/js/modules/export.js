/**
 * modules/export.js
 * Exportación a CSV, JSON y PDF
 */

import { getState } from "../state.js";
import { mostrarToast } from "../ui.js";
import { CATEGORIAS, MENSAJES } from "../constants.js";
import { obtenerFechaHoy } from "../utils.js";
import { periodoVisible } from "./period-dates.js";
import { sumarTransferencias } from "./savings-core.js";
import { generarHTMLReportePDF, imprimirReportePDF } from "./report-pdf.js";

function neutralizarFormulaCSV(value) {
  const text = String(value ?? "");
  return /^[\s]*[=+\-@]|\t|\r/.test(text) ? `'${text}` : text;
}

function celdaCSV(value) {
  const segura = neutralizarFormulaCSV(value).replace(/"/g, '""');
  return `"${segura}"`;
}

function etiquetaCategoria(categoriaId) {
  const todasLas = [...CATEGORIAS.ingreso, ...CATEGORIAS.egreso];
  const catObj = todasLas.find((c) => c.id === categoriaId);
  return catObj ? catObj.label : categoriaId;
}

export function calcularBalanceReporte(totalIngresos, totalEgresos, savingsTransfers = []) {
  return totalIngresos - totalEgresos + sumarTransferencias(savingsTransfers);
}

export function obtenerDatosPeriodoActual(state = getState(), now = new Date()) {
  const { start, end } = periodoVisible(state, now);
  const transactions = (state.transactions || []).filter(
    (transaction) => transaction.fecha >= start && transaction.fecha <= end
  );
  const savingsTransfers = (state.savingsTransfers || []).filter(
    (transfer) => transfer.fecha >= start && transfer.fecha <= end
  );

  return { start, end, transactions, savingsTransfers };
}

export function obtenerDatosPeriodoHistorico(entry, state = getState()) {
  if (!entry?.start || !entry?.end) return null;

  return {
    start: entry.start,
    end: entry.end,
    transactions: Array.isArray(entry.transactions)
      ? entry.transactions
      : (state.transactions || []).filter(
          (transaction) => transaction.fecha >= entry.start && transaction.fecha <= entry.end
        ),
    savingsTransfers: Array.isArray(entry.savingsTransfers)
      ? entry.savingsTransfers
      : (state.savingsTransfers || []).filter(
          (transfer) => transfer.fecha >= entry.start && transfer.fecha <= entry.end
        ),
  };
}

/**
 * Exporta transacciones a CSV
 */
export function exportarCSV(datos = null) {
  const exportData = datos || obtenerDatosPeriodoActual(getState());
  const { start, end, transactions, savingsTransfers } = exportData;

  if (transactions.length === 0) {
    mostrarToast("error", MENSAJES.error.noHayDatos);
    return;
  }

  const rows = [["ID", "Fecha", "Tipo", "Categoría", "Monto", "Detalle"]];

  transactions.forEach((t) => {
    rows.push([
      t.id,
      t.fecha,
      t.tipo,
      etiquetaCategoria(t.categoria),
      t.monto,
      t.detalle || "Sin detalle",
    ]);
  });
  savingsTransfers.forEach((item) => {
    rows.push([item.id, item.fecha, "transferencia_ahorro", "Ahorro al balance", item.monto, item.detalle || "Uso de ahorro"]);
  });

  const csvContent = `\uFEFF${rows.map((row) => row.map(celdaCSV).join(",")).join("\n")}\n`;

  descargarArchivo(
    csvContent,
    `Finanzas_Periodo_${start}_${end}.csv`,
    "text/csv",
  );
  mostrarToast("success", MENSAJES.success.descargar);
}

/**
 * Exporta transacciones a JSON
 */
export function exportarJSON() {
  const state = getState();

  if (state.transactions.length === 0) {
    mostrarToast("error", MENSAJES.error.noHayDatos);
    return;
  }

  const data = {
    exportDate: new Date().toISOString(),
    transactionCount: state.transactions.length,
    transactions: state.transactions,
    savings: state.savings,
    savingsTransfers: state.savingsTransfers || [],
    periodHistory: state.periodHistory,
  };

  const jsonContent = JSON.stringify(data, null, 2);
  descargarArchivo(
    jsonContent,
    `Finanzas_Export_${obtenerFechaHoy()}.json`,
    "application/json",
  );
  mostrarToast("success", MENSAJES.success.descargar);
}

/**
 * Descarga un archivo
 * @param {string} content
 * @param {string} filename
 * @param {string} mimeType
 */
function descargarArchivo(content, filename, mimeType) {
  const blob = new Blob([content], { type: `${mimeType};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.setAttribute("href", url);
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Genera reporte de resumen
 */
export function generarReporte() {
  const state = getState();

  if (state.transactions.length === 0) {
    mostrarToast("error", "No hay datos para generar reporte");
    return;
  }

  let totalIngresos = 0;
  let totalEgresos = 0;
  const porCategoria = {};

  state.transactions.forEach((t) => {
    const monto = parseFloat(t.monto) || 0;

    if (t.tipo === "ingreso") {
      totalIngresos += monto;
    } else {
      totalEgresos += monto;
    }

    const nombreCat = etiquetaCategoria(t.categoria);

    if (!porCategoria[nombreCat]) {
      porCategoria[nombreCat] = { monto: 0, cantidad: 0 };
    }

    porCategoria[nombreCat].monto += monto;
    porCategoria[nombreCat].cantidad += 1;
  });

  const reporte = {
    generado: new Date().toISOString(),
    resumen: {
      totalIngresos,
      totalEgresos,
      balance: totalIngresos - totalEgresos,
      transacciones: state.transactions.length,
    },
    porCategoria,
  };

  // Descargarlo
  const content = JSON.stringify(reporte, null, 2);
  descargarArchivo(
    content,
    `Reporte_${obtenerFechaHoy()}.json`,
    "application/json",
  );
  mostrarToast("success", "Reporte generado y descargado");
}

/**
 * Exporta reporte como PDF (abre ventana de impresión)
 */
export function exportarPDF(datos = null) {
  const state = getState();
  const exportData = datos || obtenerDatosPeriodoActual(state);
  const { start, end, transactions, savingsTransfers } = exportData;

  if (transactions.length === 0) {
    mostrarToast("error", MENSAJES.error.noHayDatos);
    return;
  }

  let totalIngresos = 0;
  let totalEgresos = 0;

  transactions.forEach((t) => {
    const monto = parseFloat(t.monto) || 0;
    if (t.tipo === "ingreso") {
      totalIngresos += monto;
    } else {
      totalEgresos += monto;
    }
  });

  const balance = calcularBalanceReporte(totalIngresos, totalEgresos, savingsTransfers);

  const transactionsWithCategory = transactions.map((transaction) => ({
    ...transaction,
    categoryLabel: etiquetaCategoria(transaction.categoria),
  }));
  const htmlPDF = generarHTMLReportePDF({
    start,
    end,
    transactions: transactionsWithCategory,
    savingsTransfers,
    totalIngresos,
    totalEgresos,
    balance,
  });

  // Abrir ventana de impresión
  const reporteBlob = new Blob([htmlPDF], { type: "text/html;charset=utf-8" });
  const reporteUrl = URL.createObjectURL(reporteBlob);
  const printWindow = window.open(reporteUrl, "_blank");
  if (printWindow) {
    imprimirReportePDF(printWindow);
    setTimeout(() => URL.revokeObjectURL(reporteUrl), 60000);
    mostrarToast("success", "Reporte PDF listo para imprimir/guardar");
  } else {
    URL.revokeObjectURL(reporteUrl);
    mostrarToast("error", "El navegador bloqueó la ventana emergente. Permite ventanas emergentes para exportar PDF.");
  }
}

export function exportarPeriodoHistoricoCSV(entry) {
  const datos = obtenerDatosPeriodoHistorico(entry);
  if (datos) exportarCSV(datos);
}

export function exportarPeriodoHistoricoPDF(entry) {
  const datos = obtenerDatosPeriodoHistorico(entry);
  if (datos) exportarPDF(datos);
}

export default {
  exportarCSV,
  exportarJSON,
  generarReporte,
  exportarPDF,
  obtenerDatosPeriodoActual,
  obtenerDatosPeriodoHistorico,
  exportarPeriodoHistoricoCSV,
  exportarPeriodoHistoricoPDF,
};
