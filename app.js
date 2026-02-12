const STORAGE_KEY = "trading_journal_trades_v1";

let trades = [];
let editingTradeId = null;
let pnlChart = null;

const dom = {};

function getTodayISODate() {
  return new Date().toISOString().split("T")[0];
}

function round2(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function formatCurrency(value) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
    minimumFractionDigits: 2,
  }).format(value);
}

function formatPercent(value) {
  return `${value >= 0 ? "" : "-"}${Math.abs(value).toFixed(2)}%`;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function calculatePnL(trade) {
  const { direction, entryPrice, exitPrice, quantity } = trade;

  const grossPnl =
    direction === "long"
      ? (exitPrice - entryPrice) * quantity
      : (entryPrice - exitPrice) * quantity;

  const notional = entryPrice * quantity;
  const pnlPercent = notional > 0 ? (grossPnl / notional) * 100 : 0;

  return {
    pnl: round2(grossPnl),
    pnlPercent: round2(pnlPercent),
    isWin: grossPnl > 0,
  };
}

function sanitizeTrade(candidate) {
  if (!candidate || typeof candidate !== "object") {
    return null;
  }

  const parsed = {
    id: String(candidate.id || ""),
    date: String(candidate.date || ""),
    symbol: String(candidate.symbol || "").toUpperCase(),
    direction: candidate.direction === "short" ? "short" : "long",
    entryPrice: Number(candidate.entryPrice),
    exitPrice: Number(candidate.exitPrice),
    quantity: Number(candidate.quantity),
    setup: String(candidate.setup || ""),
    notes: String(candidate.notes || ""),
    createdAt: String(candidate.createdAt || new Date().toISOString()),
    updatedAt: String(candidate.updatedAt || new Date().toISOString()),
  };

  if (!parsed.id || !parsed.date || !parsed.symbol) {
    return null;
  }

  if (!Number.isFinite(parsed.entryPrice) || !Number.isFinite(parsed.exitPrice) || !Number.isFinite(parsed.quantity)) {
    return null;
  }

  if (parsed.entryPrice <= 0 || parsed.exitPrice <= 0 || parsed.quantity <= 0) {
    return null;
  }

  const pnlResult = calculatePnL(parsed);

  return {
    ...parsed,
    ...pnlResult,
  };
}

function loadTrades() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      trades = [];
      return;
    }

    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      trades = [];
      return;
    }

    trades = parsed.map(sanitizeTrade).filter(Boolean);
  } catch (error) {
    console.error("Failed to load trades from localStorage.", error);
    trades = [];
  }
}

function saveTrades() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(trades));
}

function compareByDateAsc(a, b) {
  const dateDelta = a.date.localeCompare(b.date);
  if (dateDelta !== 0) {
    return dateDelta;
  }
  return a.createdAt.localeCompare(b.createdAt);
}

function computeDerivedData() {
  const sortedAsc = [...trades].sort(compareByDateAsc);

  let totalPnl = 0;
  let winningTrades = 0;
  let losingTrades = 0;
  let sumWins = 0;
  let sumLosses = 0;
  let cumulative = 0;

  const chartData = [];

  for (const trade of sortedAsc) {
    totalPnl += trade.pnl;

    if (trade.pnl > 0) {
      winningTrades += 1;
      sumWins += trade.pnl;
    } else if (trade.pnl < 0) {
      losingTrades += 1;
      sumLosses += trade.pnl;
    }

    cumulative += trade.pnl;
    chartData.push({
      date: trade.date,
      cumulative: round2(cumulative),
      tradePnl: trade.pnl,
    });
  }

  const totalTrades = sortedAsc.length;
  const winRate = totalTrades ? (winningTrades / totalTrades) * 100 : 0;
  const avgWin = winningTrades ? sumWins / winningTrades : 0;
  const avgLoss = losingTrades ? sumLosses / losingTrades : 0;

  return {
    tableRows: sortedAsc.slice().reverse(),
    chartData,
    stats: {
      totalPnl: round2(totalPnl),
      winRate: round2(winRate),
      avgWin: round2(avgWin),
      avgLoss: round2(avgLoss),
    },
  };
}

function setPositiveNegativeClass(element, value) {
  element.classList.remove("positive", "negative", "neutral");
  if (value > 0) {
    element.classList.add("positive");
  } else if (value < 0) {
    element.classList.add("negative");
  } else {
    element.classList.add("neutral");
  }
}

function renderStats(stats) {
  const totalPnlEl = dom.statTotalPnl;
  const winRateEl = dom.statWinRate;
  const avgWinEl = dom.statAvgWin;
  const avgLossEl = dom.statAvgLoss;

  totalPnlEl.textContent = formatCurrency(stats.totalPnl);
  winRateEl.textContent = `${stats.winRate.toFixed(1)}%`;
  avgWinEl.textContent = formatCurrency(stats.avgWin);
  avgLossEl.textContent = formatCurrency(stats.avgLoss);

  setPositiveNegativeClass(totalPnlEl, stats.totalPnl);
  setPositiveNegativeClass(avgWinEl, stats.avgWin);
  setPositiveNegativeClass(avgLossEl, stats.avgLoss);
}

function renderTable(rows) {
  if (!rows.length) {
    dom.tableBody.innerHTML = "";
    dom.tableEmpty.hidden = false;
    return;
  }

  dom.tableEmpty.hidden = true;

  const html = rows
    .map((trade) => {
      return `
        <tr>
          <td>${escapeHtml(trade.date)}</td>
          <td>${escapeHtml(trade.symbol)}</td>
          <td><span class="dir-pill ${trade.direction === "long" ? "dir-long" : "dir-short"}">${escapeHtml(
            trade.direction
          )}</span></td>
          <td class="text-right">${formatCurrency(trade.entryPrice)}</td>
          <td class="text-right">${formatCurrency(trade.exitPrice)}</td>
          <td class="text-right">${trade.quantity}</td>
          <td class="text-right ${trade.pnl > 0 ? "positive" : trade.pnl < 0 ? "negative" : "neutral"}">${formatCurrency(
            trade.pnl
          )}</td>
          <td class="text-right ${trade.pnlPercent > 0 ? "positive" : trade.pnlPercent < 0 ? "negative" : "neutral"}">${formatPercent(
            trade.pnlPercent
          )}</td>
          <td>${escapeHtml(trade.setup || "-")}</td>
          <td class="text-right">
            <span class="action-group">
              <button class="btn btn-edit" type="button" data-action="edit" data-id="${escapeHtml(trade.id)}">Edit</button>
              <button class="btn btn-delete" type="button" data-action="delete" data-id="${escapeHtml(trade.id)}">Delete</button>
            </span>
          </td>
        </tr>
      `;
    })
    .join("");

  dom.tableBody.innerHTML = html;
}

function renderChart(chartData) {
  if (typeof Chart === "undefined") {
    dom.chartEmpty.hidden = false;
    dom.chartEmpty.textContent = "Chart library failed to load. Table and stats are still available.";
    return;
  }

  if (!chartData.length) {
    dom.chartEmpty.hidden = false;
    dom.chartEmpty.textContent = "No trades yet. Add your first trade to build your equity curve.";
    if (pnlChart) {
      pnlChart.destroy();
      pnlChart = null;
    }
    return;
  }

  dom.chartEmpty.hidden = true;

  const labels = chartData.map((point) => point.date);
  const values = chartData.map((point) => point.cumulative);
  const pointTradePnl = chartData.map((point) => point.tradePnl);
  const ctx = dom.pnlChart.getContext("2d");

  if (pnlChart) {
    pnlChart.data.labels = labels;
    pnlChart.data.datasets[0].data = values;
    pnlChart.data.datasets[0].pointTradePnl = pointTradePnl;
    pnlChart.update();
    return;
  }

  pnlChart = new Chart(ctx, {
    type: "line",
    data: {
      labels,
      datasets: [
        {
          label: "Cumulative P&L",
          data: values,
          pointTradePnl,
          borderColor: "#37adff",
          pointBorderColor: "#37adff",
          pointBackgroundColor: (context) => (context.raw >= 0 ? "#23c983" : "#ff5f75"),
          pointRadius: 3,
          pointHoverRadius: 5,
          borderWidth: 2,
          fill: true,
          backgroundColor: "rgba(55, 173, 255, 0.16)",
          tension: 0.25,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          labels: {
            color: "#d7e5f5",
          },
        },
        tooltip: {
          callbacks: {
            label(context) {
              const value = Number(context.parsed.y || 0);
              const tradePnl = Number(context.dataset.pointTradePnl?.[context.dataIndex] || 0);
              return `Cumulative: ${formatCurrency(value)} | Trade: ${formatCurrency(tradePnl)}`;
            },
          },
        },
      },
      scales: {
        x: {
          grid: { color: "rgba(255,255,255,0.06)" },
          ticks: { color: "#a8c0d8" },
        },
        y: {
          grid: { color: "rgba(255,255,255,0.06)" },
          ticks: {
            color: "#a8c0d8",
            callback(value) {
              return formatCurrency(Number(value));
            },
          },
        },
      },
    },
  });
}

function clearErrors() {
  const errorNodes = dom.tradeForm.querySelectorAll(".error-text");
  errorNodes.forEach((node) => {
    node.textContent = "";
  });
}

function showErrors(errors) {
  clearErrors();
  Object.entries(errors).forEach(([field, message]) => {
    const el = document.getElementById(`error-${field}`);
    if (el) {
      el.textContent = message;
    }
  });
}

function getFormData() {
  return {
    date: dom.date.value.trim(),
    symbol: dom.symbol.value.trim().toUpperCase(),
    direction: dom.direction.value === "short" ? "short" : "long",
    entryPrice: Number(dom.entryPrice.value),
    exitPrice: Number(dom.exitPrice.value),
    quantity: Number(dom.quantity.value),
    setup: dom.setup.value.trim(),
    notes: dom.notes.value.trim(),
  };
}

function validateTrade(data) {
  const errors = {};

  if (!data.date) {
    errors.date = "Date is required.";
  }
  if (!data.symbol) {
    errors.symbol = "Symbol is required.";
  }
  if (!["long", "short"].includes(data.direction)) {
    errors.direction = "Direction must be long or short.";
  }

  if (!Number.isFinite(data.entryPrice) || data.entryPrice <= 0) {
    errors.entryPrice = "Entry price must be a positive number.";
  }
  if (!Number.isFinite(data.exitPrice) || data.exitPrice <= 0) {
    errors.exitPrice = "Exit price must be a positive number.";
  }
  if (!Number.isFinite(data.quantity) || data.quantity <= 0) {
    errors.quantity = "Quantity must be a positive number.";
  }

  return errors;
}

function renderPreview() {
  const draft = getFormData();
  const hasNumbers =
    Number.isFinite(draft.entryPrice) &&
    Number.isFinite(draft.exitPrice) &&
    Number.isFinite(draft.quantity) &&
    draft.entryPrice > 0 &&
    draft.exitPrice > 0 &&
    draft.quantity > 0;

  if (!hasNumbers) {
    dom.pnlPreviewValue.textContent = "$0.00";
    dom.pnlPreviewPercent.textContent = "0.00%";
    setPositiveNegativeClass(dom.pnlPreviewValue, 0);
    setPositiveNegativeClass(dom.pnlPreviewPercent, 0);
    return;
  }

  const preview = calculatePnL(draft);
  dom.pnlPreviewValue.textContent = formatCurrency(preview.pnl);
  dom.pnlPreviewPercent.textContent = formatPercent(preview.pnlPercent);
  setPositiveNegativeClass(dom.pnlPreviewValue, preview.pnl);
  setPositiveNegativeClass(dom.pnlPreviewPercent, preview.pnlPercent);
}

function resetFormDefaults() {
  dom.tradeForm.reset();
  dom.date.value = getTodayISODate();
  dom.direction.value = "long";
  dom.symbol.value = "";
  dom.entryPrice.value = "";
  dom.exitPrice.value = "";
  dom.quantity.value = "";
  dom.setup.value = "";
  dom.notes.value = "";
  clearErrors();
  renderPreview();
}

function openTradeModal(tradeId) {
  editingTradeId = tradeId || null;
  clearErrors();

  if (editingTradeId) {
    const trade = trades.find((item) => item.id === editingTradeId);
    if (!trade) {
      return;
    }
    dom.tradeModalTitle.textContent = "Edit Trade";
    dom.saveTradeBtn.textContent = "Update Trade";
    dom.date.value = trade.date;
    dom.symbol.value = trade.symbol;
    dom.direction.value = trade.direction;
    dom.entryPrice.value = String(trade.entryPrice);
    dom.exitPrice.value = String(trade.exitPrice);
    dom.quantity.value = String(trade.quantity);
    dom.setup.value = trade.setup || "";
    dom.notes.value = trade.notes || "";
  } else {
    dom.tradeModalTitle.textContent = "Add Trade";
    dom.saveTradeBtn.textContent = "Save Trade";
    resetFormDefaults();
  }

  renderPreview();
  dom.tradeModal.classList.add("is-open");
  dom.tradeModal.setAttribute("aria-hidden", "false");
  document.body.classList.add("modal-open");
  window.setTimeout(() => dom.symbol.focus(), 0);
}

function closeTradeModal() {
  dom.tradeModal.classList.remove("is-open");
  dom.tradeModal.setAttribute("aria-hidden", "true");
  document.body.classList.remove("modal-open");
  editingTradeId = null;
  clearErrors();
}

function submitTrade(formData) {
  const errors = validateTrade(formData);
  if (Object.keys(errors).length > 0) {
    showErrors(errors);
    return;
  }

  const pnlData = calculatePnL(formData);
  const now = new Date().toISOString();

  if (editingTradeId) {
    const existing = trades.find((item) => item.id === editingTradeId);
    if (!existing) {
      return;
    }

    const updatedTrade = {
      ...existing,
      ...formData,
      ...pnlData,
      updatedAt: now,
    };

    trades = trades.map((item) => (item.id === editingTradeId ? updatedTrade : item));
  } else {
    const newTrade = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      ...formData,
      ...pnlData,
      createdAt: now,
      updatedAt: now,
    };
    trades.push(newTrade);
  }

  saveTrades();
  closeTradeModal();
  renderApp();
}

function deleteTrade(tradeId) {
  const trade = trades.find((item) => item.id === tradeId);
  if (!trade) {
    return;
  }

  const confirmed = window.confirm(`Delete trade ${trade.symbol} on ${trade.date}?`);
  if (!confirmed) {
    return;
  }

  trades = trades.filter((item) => item.id !== tradeId);
  saveTrades();
  renderApp();
}

function renderApp() {
  const derived = computeDerivedData();
  renderStats(derived.stats);
  renderTable(derived.tableRows);
  renderChart(derived.chartData);
}

function bindEvents() {
  dom.newTradeBtn.addEventListener("click", () => openTradeModal());
  dom.closeModalBtn.addEventListener("click", closeTradeModal);
  dom.cancelTradeBtn.addEventListener("click", closeTradeModal);

  dom.tradeModal.addEventListener("click", (event) => {
    const target = event.target;
    if (target instanceof HTMLElement && target.dataset.closeModal === "true") {
      closeTradeModal();
    }
  });

  dom.tradeForm.addEventListener("submit", (event) => {
    event.preventDefault();
    submitTrade(getFormData());
  });

  dom.symbol.addEventListener("input", (event) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) {
      return;
    }
    input.value = input.value.toUpperCase();
  });

  ["direction", "entryPrice", "exitPrice", "quantity"].forEach((id) => {
    document.getElementById(id).addEventListener("input", renderPreview);
  });

  dom.tableBody.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) {
      return;
    }

    const actionBtn = target.closest("button[data-action]");
    if (!actionBtn) {
      return;
    }

    const action = actionBtn.getAttribute("data-action");
    const id = actionBtn.getAttribute("data-id");
    if (!id) {
      return;
    }

    if (action === "edit") {
      openTradeModal(id);
      return;
    }

    if (action === "delete") {
      deleteTrade(id);
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && dom.tradeModal.classList.contains("is-open")) {
      closeTradeModal();
    }
  });
}

function cacheDom() {
  dom.newTradeBtn = document.getElementById("newTradeBtn");
  dom.statTotalPnl = document.getElementById("statTotalPnl");
  dom.statWinRate = document.getElementById("statWinRate");
  dom.statAvgWin = document.getElementById("statAvgWin");
  dom.statAvgLoss = document.getElementById("statAvgLoss");
  dom.tableBody = document.getElementById("tradesTableBody");
  dom.tableEmpty = document.getElementById("tableEmpty");
  dom.pnlChart = document.getElementById("pnlChart");
  dom.chartEmpty = document.getElementById("chartEmpty");
  dom.tradeModal = document.getElementById("tradeModal");
  dom.tradeModalTitle = document.getElementById("tradeModalTitle");
  dom.tradeForm = document.getElementById("tradeForm");
  dom.closeModalBtn = document.getElementById("closeModalBtn");
  dom.cancelTradeBtn = document.getElementById("cancelTradeBtn");
  dom.saveTradeBtn = document.getElementById("saveTradeBtn");
  dom.date = document.getElementById("date");
  dom.symbol = document.getElementById("symbol");
  dom.direction = document.getElementById("direction");
  dom.entryPrice = document.getElementById("entryPrice");
  dom.exitPrice = document.getElementById("exitPrice");
  dom.quantity = document.getElementById("quantity");
  dom.setup = document.getElementById("setup");
  dom.notes = document.getElementById("notes");
  dom.pnlPreviewValue = document.getElementById("pnlPreviewValue");
  dom.pnlPreviewPercent = document.getElementById("pnlPreviewPercent");
}

function initialize() {
  cacheDom();
  bindEvents();
  loadTrades();
  resetFormDefaults();
  renderApp();
}

document.addEventListener("DOMContentLoaded", initialize);
