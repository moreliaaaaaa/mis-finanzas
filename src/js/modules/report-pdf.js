import { escapeHTML, formatMoneda, formatearFechaTexto } from "../utils.js";
import { sumarTransferencias } from "./savings-core.js";
import reportTemplate from "../../templates/report-pdf.html?raw";
import reportStyles from "../../styles/report-pdf.css?inline";

function renderTransactionRow(transaction) {
  const isIncome = transaction.tipo === "ingreso";
  const typeLabel = isIncome ? "Ingreso" : "Egreso";
  const typeClass = isIncome ? "transaction-type--income" : "transaction-type--expense";

  return `
    <tr>
      <td>${escapeHTML(formatearFechaTexto(transaction.fecha))}</td>
      <td><span class="transaction-type ${typeClass}">${typeLabel}</span></td>
      <td>${escapeHTML(transaction.categoryLabel)}</td>
      <td class="transaction-amount">${escapeHTML(formatMoneda(transaction.monto))}</td>
      <td>${escapeHTML(transaction.detalle || "-")}</td>
    </tr>
  `;
}

function renderSavingsTransfers(transfers) {
  if (!transfers.length) return "";

  const rows = transfers.map((item) => `
    <tr>
      <td>${escapeHTML(formatearFechaTexto(item.fecha))}</td>
      <td>${escapeHTML(item.detalle || "Uso de ahorro")}</td>
      <td class="amount">${escapeHTML(formatMoneda(item.monto))}</td>
    </tr>
  `).join("");

  return `
    <section class="savings-transfers">
      <h2>Transferencias desde ahorro</h2>
      <p>Movimientos internos: no aumentan los ingresos totales del reporte.</p>
      <table>
        <thead>
          <tr>
            <th>Fecha</th>
            <th>Detalle</th>
            <th class="amount">Monto</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </section>
  `;
}

export function generarHTMLReportePDF({
  start,
  end,
  transactions,
  savingsTransfers,
  totalIngresos,
  totalEgresos,
  balance,
}) {
  const transferidoDesdeAhorros = sumarTransferencias(savingsTransfers);
  const values = {
    styles: reportStyles,
    generatedDate: new Date().toLocaleDateString("es-ES", {
      year: "numeric",
      month: "long",
      day: "numeric",
    }),
    totalIngresos: formatMoneda(totalIngresos),
    totalEgresos: formatMoneda(totalEgresos),
    balance: formatMoneda(balance),
    balanceNote: transferidoDesdeAhorros > 0
      ? `Incluye ${formatMoneda(transferidoDesdeAhorros)} transferidos desde ahorros; no cuentan como ingresos.`
      : "",
    transactionRows: transactions.map(renderTransactionRow).join(""),
    savingsTransfersSection: renderSavingsTransfers(savingsTransfers),
    periodStart: formatearFechaTexto(start),
    periodEnd: formatearFechaTexto(end),
    transactionCount: String(transactions.length),
  };

  return reportTemplate.replace(/\{\{(\w+)\}\}/g, (placeholder, key) => {
    if (["styles", "transactionRows", "savingsTransfersSection"].includes(key)) {
      return values[key] ?? "";
    }
    return escapeHTML(values[key] ?? placeholder);
  });
}

export function imprimirReportePDF(printWindow) {
  printWindow.addEventListener("load", () => {
    setTimeout(() => printWindow.print(), 300);
  }, { once: true });
}
