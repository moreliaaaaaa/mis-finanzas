import test from "node:test";
import assert from "node:assert/strict";
import { prepararCorreccionPeriodoCerrado } from "../src/js/modules/period-corrections.js";

const state = {
  periodDay: 4,
  savings: 529500,
  savingsTransfers: [],
  debt: 0,
  currentPeriodStart: "2026-11-05",
  currentPeriodEnd: "2026-12-04",
  periodHistory: [{
    id: "closed",
    start: "2026-10-05",
    end: "2026-11-04",
    totalIngresos: 1014500,
    totalEgresos: 485000,
    transactionCount: 20,
    operatingBalance: 529500,
    fromSavings: 0,
    balance: 529500,
    savingsAdded: 529500,
    savingsAfter: 529500,
    debtAdded: 0,
    debtAfter: 0,
    result: "ahorro",
    transactions: [],
  }],
};

test("un egreso agregado al último periodo cerrado actualiza su ahorro acumulado", () => {
  const correction = prepararCorreccionPeriodoCerrado(state, {
    id: "rent",
    tipo: "egreso",
    categoria: "arriendo",
    monto: 435500,
    fecha: "2026-11-04",
    detalle: "Pago de arriendo",
  }, "Arriendo");

  assert.equal(correction.savings, 94000);
  assert.equal(correction.debt, 0);
  assert.equal(correction.periodHistory[0].totalEgresos, 920500);
  assert.equal(correction.periodHistory[0].balance, 94000);
  assert.equal(correction.periodHistory[0].savingsAdded, 94000);
  assert.equal(correction.periodHistory[0].savingsAfter, 94000);
  assert.equal(correction.periodHistory[0].transactionCount, 21);
  assert.equal(correction.periodHistory[0].transactions[0].categoryLabel, "Arriendo");
  assert.equal(state.savings, 529500);
});

test("un movimiento de un periodo aún abierto no modifica cierres", () => {
  const correction = prepararCorreccionPeriodoCerrado(state, {
    id: "today",
    tipo: "egreso",
    categoria: "arriendo",
    monto: 435500,
    fecha: "2026-11-05",
    detalle: "Pago de arriendo",
  }, "Arriendo");

  assert.equal(correction, null);
});

test("rechaza corregir un periodo cerrado que no sea el más reciente", () => {
  const olderPeriodState = {
    ...state,
    periodHistory: [
      { ...state.periodHistory[0], end: "2026-11-04" },
      { id: "newer", start: "2026-11-05", end: "2026-12-04", balance: 0 },
    ],
  };
  assert.throws(() => prepararCorreccionPeriodoCerrado(olderPeriodState, {
    id: "old",
    tipo: "egreso",
    categoria: "arriendo",
    monto: 435500,
    fecha: "2026-11-04",
    detalle: "Pago de arriendo",
  }, "Arriendo"));
});
