function datosPeriodo(state) {
  return {
    periodDay: state.periodDay,
    savings: state.savings,
    savingsTransfers: state.savingsTransfers || [],
    debt: state.debt,
    currentPeriodStart: state.currentPeriodStart,
    currentPeriodEnd: state.currentPeriodEnd,
    periodHistory: state.periodHistory || [],
  };
}

export function prepararCorreccionPeriodoCerrado(state, transaction, categoryLabel) {
  const history = Array.isArray(state.periodHistory) ? state.periodHistory : [];
  const matchingIndex = history.findIndex(
    (entry) => transaction.fecha >= entry.start && transaction.fecha <= entry.end
  );
  if (matchingIndex < 0) return null;

  const latestIndex = history.reduce(
    (latest, entry, index) => entry.end > history[latest].end ? index : latest,
    0
  );
  if (matchingIndex !== latestIndex) {
    throw new Error("Solo se pueden corregir movimientos del período cerrado más reciente.");
  }
  if (!["ingreso", "egreso"].includes(transaction.tipo) ||
      !Number.isFinite(transaction.monto) || transaction.monto <= 0) {
    throw new Error("El movimiento para corregir el período no es válido.");
  }

  const entry = history[matchingIndex];
  const fromSavings = Number(entry.fromSavings) || 0;
  const oldBalance = Number(entry.balance);
  const operatingBalance = Number.isFinite(Number(entry.operatingBalance))
    ? Number(entry.operatingBalance)
    : oldBalance - fromSavings;
  if (!Number.isFinite(oldBalance) || !Number.isFinite(operatingBalance)) {
    throw new Error("El cierre seleccionado no tiene saldos válidos para corregir.");
  }

  const delta = transaction.tipo === "ingreso" ? transaction.monto : -transaction.monto;
  const nextOperatingBalance = operatingBalance + delta;
  const nextBalance = nextOperatingBalance + fromSavings;
  const oldSavingsAdded = Number(entry.savingsAdded ?? Math.max(0, oldBalance));
  const oldDebtAdded = Number(entry.debtAdded ?? Math.max(0, -oldBalance));
  const savingsAdded = Math.max(0, nextBalance);
  const debtAdded = Math.max(0, -nextBalance);
  const savings = Number(state.savings) - oldSavingsAdded + savingsAdded;
  const debt = Number(state.debt) - oldDebtAdded + debtAdded;
  if (!Number.isFinite(savings) || savings < 0 || !Number.isFinite(debt) || debt < 0) {
    throw new Error("La corrección dejaría un saldo acumulado inválido.");
  }

  const existingTransactions = Array.isArray(entry.transactions) ? entry.transactions : [];
  const updatedEntry = {
    ...entry,
    totalIngresos: (Number(entry.totalIngresos) || 0) +
      (transaction.tipo === "ingreso" ? transaction.monto : 0),
    totalEgresos: (Number(entry.totalEgresos) || 0) +
      (transaction.tipo === "egreso" ? transaction.monto : 0),
    operatingBalance: nextOperatingBalance,
    balance: nextBalance,
    transactionCount: (Number(entry.transactionCount) || existingTransactions.length) + 1,
    transactions: [
      ...existingTransactions,
      { ...transaction, categoryLabel: categoryLabel || transaction.categoria },
    ],
    savingsAdded,
    savingsAfter: Number.isFinite(Number(entry.savingsAfter))
      ? Number(entry.savingsAfter) - oldSavingsAdded + savingsAdded
      : undefined,
    debtAdded,
    debtAfter: Number.isFinite(Number(entry.debtAfter))
      ? Number(entry.debtAfter) - oldDebtAdded + debtAdded
      : undefined,
    result: nextBalance > 0 ? "ahorro" : nextBalance < 0 ? "deficit" : "equilibrio",
  };
  const periodHistory = history.map((item, index) => index === matchingIndex ? updatedEntry : item);
  return {
    ...datosPeriodo(state),
    savings,
    debt,
    periodHistory,
  };
}
