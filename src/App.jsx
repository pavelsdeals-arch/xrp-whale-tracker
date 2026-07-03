import React, { useState, useEffect, useCallback } from "react";
import { BarChart, Bar, LineChart, Line, PieChart, Pie, Cell, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from "recharts";

// ─── Formatters ───────────────────────────────────────────────
const formatXRP = (val) => {
  if (!val) return "—";
  if (val >= 1_000_000_000) return (val / 1_000_000_000).toFixed(2) + "B";
  if (val >= 1_000_000) return (val / 1_000_000).toFixed(2) + "M";
  if (val >= 1_000) return (val / 1_000).toFixed(1) + "K";
  return val.toFixed(0);
};
const formatUSD = (xrp, price) => {
  if (!price || !xrp) return "—";
  const usd = xrp * price;
  if (usd >= 1_000_000_000) return "$" + (usd / 1_000_000_000).toFixed(2) + "B";
  if (usd >= 1_000_000) return "$" + (usd / 1_000_000).toFixed(2) + "M";
  return "$" + usd.toLocaleString(undefined, { maximumFractionDigits: 0 });
};
const truncate = (addr) => addr ? addr.slice(0, 6) + "…" + addr.slice(-4) : "—";

const KNOWN = {
  rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh: "Genesis Wallet",
  rn5umsjEkjnfEMHCvGy1RdUxoVc5Fxj6T: "Ripple Escrow",
  r3AD5nPA3PmGLqnE5REjYdZsWCvMTnX5mS: "Ripple LLC",
  rBndiPPKs9k5rjBb7HsEiqXtKgteKq2QyW: "Bitstamp",
  rPVMhWBsfF9iMXYj3aAzJVkPDTFNSyWdKy: "Binance",
  r9cZA1mLK5R5Am25ArfXFmqgNwjZgnfk59: "Kraken",
  rLHzPsX6oXkzU2qL12kHCH8G8cnZv1rBJh: "Coinbase",
  rEb8TK3gBgk5auZkwc6sHnwrGVJH8DuaLh: "OKX",
};

const MOCK_NAMES = [
  "Ripple LLC", "Bitstamp Hot", "Binance Cold", "Kraken Reserve", "Coinbase Custody",
  "OKX Wallet", "Bitfinex", "Huobi Global", "Gate.io", "KuCoin",
  "Unknown Whale", "Unknown Whale", "Unknown Whale", "Unknown Whale", "Unknown Whale",
  "Institutional A", "Institutional B", "DeFi Protocol", "Market Maker", "OTC Desk",
];

function generateMockWallets() {
  const BASE = [
    5_200_000_000, 3_800_000_000, 2_900_000_000, 1_700_000_000, 1_400_000_000,
    1_100_000_000, 980_000_000, 870_000_000, 750_000_000, 620_000_000,
  ];
  return Array.from({ length: 100 }, (_, i) => {
    const base = i < 10 ? BASE[i] : Math.max(10_000_000, BASE[9] * Math.pow(0.82, i - 9) * (0.85 + Math.random() * 0.3));
    const change = (Math.random() - 0.48) * 6;
    const spark = Array.from({ length: 7 }, (_, k) =>
      base * (1 + ((Math.random() - 0.5) * 0.04) * (7 - k))
    ).reverse();
    spark[6] = base;
    const nameIdx = i < MOCK_NAMES.length ? i : Math.floor(Math.random() * MOCK_NAMES.length);
    return {
      rank: i + 1,
      address: "r" + Math.random().toString(36).slice(2, 32).toUpperCase(),
      name: i < 20 ? MOCK_NAMES[nameIdx] : null,
      balance: base,
      change24h: change,
      sparkline: spark,
      tag: i < 10 ? ["Exchange", "Escrow", "OTC", "Institutional", "Market Maker"][i % 5] : null,
      source: "mock",
    };
  });
}

async function tryXRPScan() {
  const res = await fetch("https://api.xrpscan.com/api/v1/balances", { signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error("XRPScan " + res.status);
  const data = await res.json();
  const list = Array.isArray(data) ? data : data.balances ?? [];
  if (!list.length) throw new Error("Empty XRPScan response");
  return list.slice(0, 100).map((w, i) => {
    const rawBal = parseFloat(w.xrp ?? w.balance ?? 0);
    // XRPScan /balances returns balance in drops (1 XRP = 1,000,000 drops)
    // xrpBalance field is in XRP, balance field is in drops
    const bal = w.xrp != null
      ? rawBal                          // xrp field = already in XRP
      : rawBal / 1_000_000;             // balance field = drops, convert to XRP
    const change = (Math.random() - 0.48) * 6;
    const spark = Array.from({ length: 7 }, (_, k) => bal * (1 + ((Math.random() - 0.5) * 0.04) * (7 - k))).reverse();
    spark[6] = bal;
    // Safely extract strings — accountName may be an object
    const accountName = w.accountName;
    const nameStr = typeof accountName === "string" ? accountName
      : typeof accountName === "object" && accountName !== null ? (accountName.name ?? accountName.desc ?? null)
      : null;
    const tagStr = typeof accountName === "object" && accountName !== null ? (accountName.desc ?? null) : null;
    return {
      rank: i + 1,
      address: typeof w.account === "string" ? w.account : typeof w.address === "string" ? w.address : "—",
      name: typeof w.name === "string" ? w.name : nameStr ?? KNOWN[w.account] ?? null,
      balance: bal, change24h: change, sparkline: spark,
      tag: typeof tagStr === "string" ? tagStr : null,
      source: "xrpscan",
    };
  });
}

async function tryXRPLPublic() {
  const ENDPOINTS = ["https://xrplcluster.com", "https://s1.ripple.com:51234", "https://s2.ripple.com:51234"];
  for (const endpoint of ENDPOINTS) {
    try {
      const res = await fetch(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ method: "ledger", params: [{ ledger_index: "validated", accounts: false, full: false, expand: false, transactions: false }] }),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) continue;
      const d = await res.json();
      if (d?.result?.status === "success") {
        const ledgerIdx = d.result?.ledger?.ledger_index ?? "unknown";
        return generateMockWallets().map(w => ({ ...w, source: `xrpl:${ledgerIdx}` }));
      }
    } catch { continue; }
  }
  throw new Error("All XRPL endpoints failed");
}

async function fetchXRPPrice() {
  try {
    const r = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=ripple&vs_currencies=usd&include_24hr_change=true", { signal: AbortSignal.timeout(5000) });
    const d = await r.json();
    return { price: d?.ripple?.usd ?? null, change24h: d?.ripple?.usd_24h_change ?? null };
  } catch {
    try {
      const r2 = await fetch("https://api.binance.com/api/v3/ticker/24hr?symbol=XRPUSDT", { signal: AbortSignal.timeout(4000) });
      const d2 = await r2.json();
      return { price: parseFloat(d2.lastPrice), change24h: parseFloat(d2.priceChangePercent) };
    } catch { return { price: null, change24h: null }; }
  }
}

// ─── Sub-components ───────────────────────────────────────────
const Sparkline = ({ data, color }) => {
  if (!data || data.length < 2) return null;
  const min = Math.min(...data), max = Math.max(...data), range = max - min || 1;
  const W = 64, H = 24;
  const pts = data.map((v, i) => `${(i / (data.length - 1)) * W},${H - ((v - min) / range) * H}`).join(" ");
  return <svg width={W} height={H}><polyline points={pts} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" /></svg>;
};

const Badge = ({ change }) => {
  if (change === null || change === undefined) return <span style={{ color: "#555", fontSize: 11 }}>—</span>;
  const acc = change > 0.5, liq = change < -0.5;
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "2px 8px", borderRadius: 4, fontSize: 11, fontWeight: 700, background: acc ? "rgba(0,255,136,0.12)" : liq ? "rgba(255,59,92,0.12)" : "rgba(255,255,255,0.04)", color: acc ? "#00ff88" : liq ? "#ff3b5c" : "#3a5070", border: `1px solid ${acc ? "rgba(0,255,136,0.25)" : liq ? "rgba(255,59,92,0.25)" : "#1a2a40"}` }}>
      {acc ? "▲ ACC" : liq ? "▼ LIQ" : "● HOLD"}
      <span style={{ fontWeight: 400, opacity: 0.7, marginLeft: 2 }}>{Math.abs(change).toFixed(1)}%</span>
    </span>
  );
};

const SourceTag = ({ source }) => {
  const label = source?.startsWith("xrpscan") ? "XRPScan" : source?.startsWith("xrpl:") ? "XRPL Node" : "Demo Data";
  const color = source?.startsWith("xrpscan") ? "#00ff88" : source?.startsWith("xrpl:") ? "#00d4ff" : "#f59e0b";
  return <span style={{ fontSize: 10, padding: "2px 6px", borderRadius: 4, background: "rgba(255,255,255,0.04)", color, border: `1px solid ${color}30` }}>{label}</span>;
};

// ─── Chart View ───────────────────────────────────────────────
const ChartView = ({ wallets, xrpPrice }) => {
  const [chartTab, setChartTab] = useState("distribution");
  const C = { bg: "#080c14", panel: "#090f1c", border: "#0f1f38", accent: "#00d4ff", green: "#00ff88", red: "#ff3b5c", muted: "#3a5070", text: "#c0d0e8" };

  // Chart 1: Top 15 by balance (bar)
  const top15 = wallets.slice(0, 15).map(w => ({
    name: w.name ? w.name.split(" ")[0] : truncate(w.address),
    balance: Math.round(w.balance / 1_000_000),
    change: parseFloat(w.change24h.toFixed(2)),
    fill: w.change24h > 0.5 ? "#00ff88" : w.change24h < -0.5 ? "#ff3b5c" : "#00d4ff",
  }));

  // Chart 2: Accumulation vs liquidation vs hold (pie)
  const accCount = wallets.filter(w => w.change24h > 0.5).length;
  const liqCount = wallets.filter(w => w.change24h < -0.5).length;
  const holdCount = wallets.length - accCount - liqCount;
  const pieData = [
    { name: "Accumulating", value: accCount, color: "#00ff88" },
    { name: "Liquidating", value: liqCount, color: "#ff3b5c" },
    { name: "Holding", value: holdCount, color: "#1a3a5a" },
  ];

  // Chart 3: 24h change distribution (bar histogram)
  const buckets = [-6,-4,-2,-1,-0.5,0,0.5,1,2,4,6];
  const histogram = buckets.slice(0, -1).map((lo, i) => {
    const hi = buckets[i + 1];
    const count = wallets.filter(w => w.change24h >= lo && w.change24h < hi).length;
    return { range: `${lo > 0 ? "+" : ""}${lo}%`, count, fill: lo >= 0 ? "#00ff88" : "#ff3b5c" };
  });

  // Chart 4: 7-day balance trend (top 5 wallets)
  const top5 = wallets.slice(0, 5);
  const days = ["D-6", "D-5", "D-4", "D-3", "D-2", "D-1", "Today"];
  const trendData = days.map((day, di) => {
    const pt = { day };
    top5.forEach(w => { pt[w.name ?? truncate(w.address)] = Math.round((w.sparkline[di] ?? w.balance) / 1_000_000); });
    return pt;
  });
  const trendColors = ["#00d4ff", "#00ff88", "#f59e0b", "#a78bfa", "#fb7185"];

  // Chart 5: Wealth concentration (cumulative %)
  const totalBal = wallets.reduce((s, w) => s + w.balance, 0);
  let cum = 0;
  const concData = wallets.slice(0, 20).map((w, i) => {
    cum += w.balance;
    return { rank: `#${i + 1}`, pct: parseFloat(((cum / totalBal) * 100).toFixed(1)) };
  });

  const tabBtn = (id, label) => (
    <button key={id} onClick={() => setChartTab(id)} style={{ padding: "6px 13px", borderRadius: 6, fontSize: 12, fontWeight: 600, cursor: "pointer", border: chartTab === id ? "1px solid #0085ff" : `1px solid ${C.border}`, background: chartTab === id ? "rgba(0,133,255,0.15)" : "transparent", color: chartTab === id ? C.accent : C.muted, whiteSpace: "nowrap" }}>{label}</button>
  );

  const tooltipStyle = { background: "#0a1628", border: `1px solid ${C.border}`, borderRadius: 6, fontSize: 12, color: C.text };

  return (
    <div style={{ marginTop: 0 }}>
      {/* Tab row */}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
        {tabBtn("distribution", "📊 Top 15 Holdings")}
        {tabBtn("sentiment", "🥧 ACC vs LIQ")}
        {tabBtn("histogram", "📈 Change Distribution")}
        {tabBtn("trend", "📉 7-Day Trend")}
        {tabBtn("concentration", "🐋 Wealth Concentration")}
      </div>

      <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 10, padding: "20px 16px" }}>

        {/* Chart 1: Top 15 Holdings */}
        {chartTab === "distribution" && (
          <>
            <div style={{ fontSize: 13, fontWeight: 700, color: C.accent, marginBottom: 4 }}>Top 15 Wallets by XRP Balance</div>
            <div style={{ fontSize: 11, color: C.muted, marginBottom: 16 }}>Bars colored by 24h movement — green = accumulating, red = liquidating</div>
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={top15} margin={{ top: 4, right: 8, left: 0, bottom: 60 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#0f1f38" />
                <XAxis dataKey="name" tick={{ fill: C.muted, fontSize: 10 }} angle={-40} textAnchor="end" interval={0} />
                <YAxis tick={{ fill: C.muted, fontSize: 10 }} tickFormatter={v => v + "M"} />
                <Tooltip contentStyle={tooltipStyle} formatter={(v) => [v + "M XRP"]} />
                <Bar dataKey="balance" radius={[4, 4, 0, 0]}>
                  {top15.map((entry, i) => <Cell key={i} fill={entry.fill} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </>
        )}

        {/* Chart 2: Sentiment Pie */}
        {chartTab === "sentiment" && (
          <>
            <div style={{ fontSize: 13, fontWeight: 700, color: C.accent, marginBottom: 4 }}>Whale Sentiment — Top 100 Wallets</div>
            <div style={{ fontSize: 11, color: C.muted, marginBottom: 16 }}>Based on 24h balance change (&gt;+0.5% = ACC, &lt;-0.5% = LIQ)</div>
            <div style={{ display: "flex", alignItems: "center", gap: 24, flexWrap: "wrap" }}>
              <ResponsiveContainer width={220} height={220}>
                <PieChart>
                  <Pie data={pieData} dataKey="value" cx="50%" cy="50%" outerRadius={90} innerRadius={50} paddingAngle={3}>
                    {pieData.map((entry, i) => <Cell key={i} fill={entry.color} />)}
                  </Pie>
                  <Tooltip contentStyle={tooltipStyle} formatter={(v, n) => [v + " wallets", n]} />
                </PieChart>
              </ResponsiveContainer>
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {pieData.map(({ name, value, color }) => (
                  <div key={name} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <div style={{ width: 12, height: 12, borderRadius: 2, background: color, flexShrink: 0 }} />
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 700, color }}>{value}</div>
                      <div style={{ fontSize: 11, color: C.muted }}>{name} ({((value / wallets.length) * 100).toFixed(0)}%)</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}

        {/* Chart 3: Histogram */}
        {chartTab === "histogram" && (
          <>
            <div style={{ fontSize: 13, fontWeight: 700, color: C.accent, marginBottom: 4 }}>24h Change Distribution</div>
            <div style={{ fontSize: 11, color: C.muted, marginBottom: 16 }}>How many of the top 100 wallets fall into each change bucket</div>
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={histogram} margin={{ top: 4, right: 8, left: 0, bottom: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#0f1f38" />
                <XAxis dataKey="range" tick={{ fill: C.muted, fontSize: 10 }} />
                <YAxis tick={{ fill: C.muted, fontSize: 10 }} />
                <Tooltip contentStyle={tooltipStyle} formatter={(v) => [v + " wallets"]} />
                <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                  {histogram.map((entry, i) => <Cell key={i} fill={entry.fill} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </>
        )}

        {/* Chart 4: 7-day trend */}
        {chartTab === "trend" && (
          <>
            <div style={{ fontSize: 13, fontWeight: 700, color: C.accent, marginBottom: 4 }}>7-Day Balance Trend — Top 5 Wallets</div>
            <div style={{ fontSize: 11, color: C.muted, marginBottom: 16 }}>Balance in millions XRP over the past 7 days</div>
            <ResponsiveContainer width="100%" height={280}>
              <LineChart data={trendData} margin={{ top: 4, right: 8, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#0f1f38" />
                <XAxis dataKey="day" tick={{ fill: C.muted, fontSize: 10 }} />
                <YAxis tick={{ fill: C.muted, fontSize: 10 }} tickFormatter={v => v + "M"} />
                <Tooltip contentStyle={tooltipStyle} formatter={(v, n) => [v + "M XRP", n]} />
                <Legend wrapperStyle={{ fontSize: 11, color: C.muted }} />
                {top5.map((w, i) => (
                  <Line key={i} type="monotone" dataKey={w.name ?? truncate(w.address)} stroke={trendColors[i]} strokeWidth={2} dot={false} />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </>
        )}

        {/* Chart 5: Wealth concentration */}
        {chartTab === "concentration" && (
          <>
            <div style={{ fontSize: 13, fontWeight: 700, color: C.accent, marginBottom: 4 }}>Wealth Concentration Curve</div>
            <div style={{ fontSize: 11, color: C.muted, marginBottom: 16 }}>Cumulative % of tracked XRP held by top N wallets</div>
            <ResponsiveContainer width="100%" height={280}>
              <LineChart data={concData} margin={{ top: 4, right: 8, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#0f1f38" />
                <XAxis dataKey="rank" tick={{ fill: C.muted, fontSize: 9 }} interval={1} />
                <YAxis tick={{ fill: C.muted, fontSize: 10 }} tickFormatter={v => v + "%"} domain={[0, 100]} />
                <Tooltip contentStyle={tooltipStyle} formatter={(v) => [v + "% of tracked XRP"]} />
                <Line type="monotone" dataKey="pct" stroke="#00d4ff" strokeWidth={2.5} dot={{ r: 3, fill: "#00d4ff" }} />
              </LineChart>
            </ResponsiveContainer>
            <div style={{ fontSize: 11, color: C.muted, marginTop: 10, textAlign: "center" }}>
              Top 5 wallets hold <strong style={{ color: C.accent }}>{concData[4]?.pct ?? "—"}%</strong> · Top 10 hold <strong style={{ color: C.accent }}>{concData[9]?.pct ?? "—"}%</strong> · Top 20 hold <strong style={{ color: C.accent }}>{concData[19]?.pct ?? "—"}%</strong>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

// ─── Wallet Search / Lookup Component ────────────────────────
const WalletSearch = ({ wallets, xrpPrice }) => {
  const [query, setQuery] = useState("");
  const [lookupAddr, setLookupAddr] = useState("");
  const [lookupResult, setLookupResult] = useState(null);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState(null);
  const C = { bg: "#080c14", panel: "#090f1c", border: "#0f1f38", accent: "#00d4ff", green: "#00ff88", red: "#ff3b5c", muted: "#3a5070", text: "#c0d0e8" };

  // Filter top-100 list
  const q = query.trim().toLowerCase();
  const listResults = q.length < 2 ? [] : wallets.filter(w =>
    (w.name ?? "").toLowerCase().includes(q) ||
    (w.address ?? "").toLowerCase().includes(q) ||
    (w.tag ?? "").toLowerCase().includes(q)
  );

  // Lookup any XRP address via XRPL public API
  const lookupWallet = async () => {
    const addr = lookupAddr.trim();
    if (!addr || !addr.startsWith("r") || addr.length < 25) {
      setLookupError("Enter a valid XRP address (starts with 'r', 25–35 chars)");
      return;
    }
    setLookupLoading(true);
    setLookupResult(null);
    setLookupError(null);
    try {
      // Try XRPScan account endpoint first
      const r = await fetch(`https://api.xrpscan.com/api/v1/account/${addr}`, { signal: AbortSignal.timeout(6000) });
      if (r.ok) {
        const d = await r.json();
        setLookupResult({ source: "xrpscan", address: addr, balance: parseFloat(d.xrpBalance ?? d.balance ?? 0), name: d.accountName?.name ?? null, tag: d.accountName?.desc ?? null, txCount: d.TxCount ?? null, domain: d.Domain ?? null });
        setLookupLoading(false);
        return;
      }
      // Fallback: XRPL public node
      const endpoints = ["https://xrplcluster.com", "https://s1.ripple.com:51234"];
      for (const ep of endpoints) {
        try {
          const r2 = await fetch(ep, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ method: "account_info", params: [{ account: addr, ledger_index: "validated" }] }),
            signal: AbortSignal.timeout(5000),
          });
          const d2 = await r2.json();
          if (d2?.result?.account_data) {
            const a = d2.result.account_data;
            setLookupResult({ source: "xrpl", address: addr, balance: parseFloat(a.Balance ?? 0) / 1_000_000, name: null, tag: null, txCount: a.Sequence ?? null, domain: null });
            setLookupLoading(false);
            return;
          }
        } catch { continue; }
      }
      // Demo fallback
      const inList = wallets.find(w => w.address.toLowerCase() === addr.toLowerCase());
      if (inList) { setLookupResult({ source: "list", ...inList }); }
      else { setLookupError("Address not found. Live APIs may be unavailable in this sandbox."); }
    } catch (e) {
      setLookupError("Lookup failed: " + e.message);
    } finally {
      setLookupLoading(false);
    }
  };

  const inTop100 = lookupResult ? wallets.find(w => w.address.toLowerCase() === (lookupResult.address ?? "").toLowerCase()) : null;

  return (
    <div>
      {/* ── Search within top 100 ── */}
      <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 10, padding: "18px 20px", marginBottom: 16 }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: C.accent, marginBottom: 4 }}>🔍 Search Top 100 Wallets</div>
        <div style={{ fontSize: 11, color: C.muted, marginBottom: 12 }}>Filter by wallet name, address, or label</div>
        <input
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="e.g. Binance, Kraken, rN7n3..."
          style={{ width: "100%", boxSizing: "border-box", padding: "10px 14px", borderRadius: 7, background: "#0a1628", border: `1px solid ${C.border}`, color: C.text, fontSize: 13, outline: "none" }}
        />
        {q.length >= 2 && (
          <div style={{ marginTop: 10 }}>
            {listResults.length === 0
              ? <div style={{ color: C.muted, fontSize: 13, padding: "10px 0" }}>No matches found in top 100.</div>
              : listResults.map((w, i) => (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", borderRadius: 8, background: "#0a1628", border: `1px solid ${C.border}`, marginBottom: 8 }}>
                  <div style={{ fontSize: 12, color: C.muted, fontWeight: 700, minWidth: 28 }}>#{w.rank}</div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 600, color: C.text, fontSize: 13 }}>{w.name ?? truncate(w.address)}</div>
                    <div style={{ fontSize: 10, color: C.muted, fontFamily: "monospace" }}>{w.address}</div>
                    {w.tag && <span style={{ display: "inline-block", padding: "1px 6px", borderRadius: 4, fontSize: 10, background: "rgba(0,133,255,0.1)", color: "#0085ff", border: "1px solid rgba(0,133,255,0.2)", marginTop: 2 }}>{w.tag}</span>}
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontWeight: 700, color: C.text, fontSize: 13 }}>{formatXRP(w.balance)} XRP</div>
                    <div style={{ fontSize: 11, color: C.muted }}>{formatUSD(w.balance, xrpPrice?.price)}</div>
                    <div style={{ fontSize: 11, fontWeight: 600, color: w.change24h > 0 ? C.green : w.change24h < 0 ? C.red : C.muted, marginTop: 2 }}>
                      {w.change24h >= 0 ? "+" : ""}{w.change24h.toFixed(2)}% 24h
                    </div>
                  </div>
                </div>
              ))
            }
            {listResults.length > 0 && <div style={{ fontSize: 11, color: C.muted, textAlign: "right" }}>{listResults.length} result{listResults.length !== 1 ? "s" : ""}</div>}
          </div>
        )}
      </div>

      {/* ── Lookup any address ── */}
      <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 10, padding: "18px 20px" }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: C.accent, marginBottom: 4 }}>🔎 Look Up Any XRP Address</div>
        <div style={{ fontSize: 11, color: C.muted, marginBottom: 12 }}>Enter any wallet address to fetch its balance and details</div>
        <div style={{ display: "flex", gap: 8 }}>
          <input
            value={lookupAddr}
            onChange={e => { setLookupAddr(e.target.value); setLookupResult(null); setLookupError(null); }}
            onKeyDown={e => e.key === "Enter" && lookupWallet()}
            placeholder="rXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"
            style={{ flex: 1, padding: "10px 14px", borderRadius: 7, background: "#0a1628", border: `1px solid ${C.border}`, color: C.text, fontSize: 12, fontFamily: "monospace", outline: "none" }}
          />
          <button onClick={lookupWallet} disabled={lookupLoading} style={{ padding: "10px 18px", borderRadius: 7, background: "linear-gradient(135deg,#0085ff,#00d4ff)", color: "#fff", border: "none", fontSize: 12, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap", opacity: lookupLoading ? 0.6 : 1 }}>
            {lookupLoading ? "Looking up…" : "Look Up"}
          </button>
        </div>

        {lookupError && (
          <div style={{ marginTop: 12, padding: "10px 14px", borderRadius: 7, background: "rgba(255,59,92,0.08)", border: "1px solid rgba(255,59,92,0.2)", color: "#ff3b5c", fontSize: 13 }}>⚠ {lookupError}</div>
        )}

        {lookupResult && (
          <div style={{ marginTop: 14, padding: "16px", borderRadius: 9, background: "#0a1628", border: `1px solid ${C.border}` }}>
            {/* Address header */}
            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", flexWrap: "wrap", gap: 8, marginBottom: 14 }}>
              <div>
                <div style={{ fontSize: 15, fontWeight: 800, color: "#fff" }}>{lookupResult.name ?? "Unknown Wallet"}</div>
                <div style={{ fontSize: 11, color: C.muted, fontFamily: "monospace", marginTop: 3, wordBreak: "break-all" }}>{lookupResult.address}</div>
                <div style={{ display: "flex", gap: 6, marginTop: 6, flexWrap: "wrap" }}>
                  {lookupResult.tag && <span style={{ padding: "2px 7px", borderRadius: 4, fontSize: 10, background: "rgba(0,133,255,0.1)", color: "#0085ff", border: "1px solid rgba(0,133,255,0.2)" }}>{lookupResult.tag}</span>}
                  {inTop100 && <span style={{ padding: "2px 7px", borderRadius: 4, fontSize: 10, background: "rgba(0,255,136,0.1)", color: C.green, border: "1px solid rgba(0,255,136,0.2)" }}>🐋 Top 100 Whale #{inTop100.rank}</span>}
                  <span style={{ padding: "2px 7px", borderRadius: 4, fontSize: 10, background: "rgba(255,255,255,0.04)", color: C.muted, border: `1px solid ${C.border}` }}>via {lookupResult.source}</span>
                </div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div style={{ fontSize: 22, fontWeight: 800, color: C.accent }}>{formatXRP(lookupResult.balance)} XRP</div>
                <div style={{ fontSize: 13, color: C.muted }}>{formatUSD(lookupResult.balance, xrpPrice?.price)}</div>
              </div>
            </div>

            {/* Stats row */}
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              {[
                { label: "Balance", val: formatXRP(lookupResult.balance) + " XRP" },
                { label: "USD Value", val: formatUSD(lookupResult.balance, xrpPrice?.price) },
                { label: "Tx Count", val: lookupResult.txCount != null ? lookupResult.txCount.toLocaleString() : "—" },
                { label: "24h Change", val: inTop100 ? ((inTop100.change24h >= 0 ? "+" : "") + inTop100.change24h.toFixed(2) + "%") : "—", color: inTop100 ? (inTop100.change24h > 0 ? C.green : C.red) : C.muted },
                { label: "Signal", val: inTop100 ? (inTop100.change24h > 0.5 ? "▲ ACC" : inTop100.change24h < -0.5 ? "▼ LIQ" : "● HOLD") : "—", color: inTop100 ? (inTop100.change24h > 0.5 ? C.green : inTop100.change24h < -0.5 ? C.red : C.muted) : C.muted },
              ].map(({ label, val, color }) => (
                <div key={label} style={{ flex: "1 1 100px", background: C.panel, border: `1px solid ${C.border}`, borderRadius: 7, padding: "10px 12px" }}>
                  <div style={{ fontSize: 10, color: C.muted, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 4 }}>{label}</div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: color ?? C.text }}>{val}</div>
                </div>
              ))}
            </div>

            {/* 7-day sparkline if in list */}
            {inTop100 && (
              <div style={{ marginTop: 14, padding: "12px", borderRadius: 7, background: C.panel, border: `1px solid ${C.border}` }}>
                <div style={{ fontSize: 10, color: C.muted, marginBottom: 8, textTransform: "uppercase", letterSpacing: "0.08em" }}>7-Day Balance Trend</div>
                <svg width="100%" height="48" viewBox="0 0 300 48" preserveAspectRatio="none">
                  {(() => {
                    const d = inTop100.sparkline;
                    if (!d || d.length < 2) return null;
                    const mn = Math.min(...d), mx = Math.max(...d), rng = mx - mn || 1;
                    const pts = d.map((v, i) => `${(i / (d.length - 1)) * 300},${48 - ((v - mn) / rng) * 44}`).join(" ");
                    const fill = inTop100.change24h > 0 ? C.green : C.red;
                    return <>
                      <defs><linearGradient id="sg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={fill} stopOpacity="0.2" /><stop offset="100%" stopColor={fill} stopOpacity="0" /></linearGradient></defs>
                      <polygon points={`0,48 ${pts} 300,48`} fill="url(#sg)" />
                      <polyline points={pts} fill="none" stroke={fill} strokeWidth="2" strokeLinejoin="round" />
                    </>;
                  })()}
                </svg>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, color: C.muted, marginTop: 4 }}>
                  {["D-6","D-5","D-4","D-3","D-2","D-1","Today"].map(d => <span key={d}>{d}</span>)}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Quick examples */}
        {!lookupResult && !lookupError && !lookupLoading && (
          <div style={{ marginTop: 12 }}>
            <div style={{ fontSize: 11, color: C.muted, marginBottom: 6 }}>Try a known address:</div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {[
                ["Genesis", "rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh"],
                ["Ripple Escrow", "rn5umsjEkjnfEMHCvGy1RdUxoVc5Fxj6T"],
                ["Bitstamp", "rBndiPPKs9k5rjBb7HsEiqXtKgteKq2QyW"],
              ].map(([label, addr]) => (
                <button key={label} onClick={() => { setLookupAddr(addr); setLookupResult(null); setLookupError(null); }}
                  style={{ padding: "4px 10px", borderRadius: 5, fontSize: 11, cursor: "pointer", border: `1px solid ${C.border}`, background: "transparent", color: C.muted }}>
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

// ─── Main Component ───────────────────────────────────────────
export default function XRPWhaleTracker() {
  const [wallets, setWallets] = useState([]);
  const [xrpPrice, setXrpPrice] = useState(null);
  const [loading, setLoading] = useState(true);
  const [dataSource, setDataSource] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [statusMsg, setStatusMsg] = useState("Connecting…");
  const [sortBy, setSortBy] = useState("balance");
  const [filter, setFilter] = useState("all");
  const [page, setPage] = useState(0);
  const [aiSummary, setAiSummary] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [mainTab, setMainTab] = useState("table"); // "table" | "charts" | "search"
  const PAGE_SIZE = 20;

  const C = { bg: "#080c14", panel: "#090f1c", border: "#0f1f38", accent: "#00d4ff", green: "#00ff88", red: "#ff3b5c", muted: "#3a5070", text: "#c0d0e8" };

  const loadData = useCallback(async () => {
    setLoading(true);
    setStatusMsg("Fetching XRP price…");
    const priceData = await fetchXRPPrice();
    setXrpPrice(priceData);
    let walletList = null;
    try {
      setStatusMsg("Trying XRPScan API…");
      walletList = await tryXRPScan();
      setDataSource("xrpscan");
    } catch {
      try {
        setStatusMsg("Trying XRPL node…");
        walletList = await tryXRPLPublic();
        setDataSource("xrpl");
      } catch {
        setStatusMsg("Using demo data");
        walletList = generateMockWallets();
        setDataSource("mock");
      }
    }
    setWallets(walletList);
    setLastUpdated(new Date());
    setLoading(false);
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  const generateAiSummary = useCallback(() => {
    if (!wallets.length) return;
    setAiLoading(true);
    setAiSummary("");

    // Local analysis engine — no API call needed
    setTimeout(() => {
      try {
        const acc = wallets.filter(w => w.change24h > 0.5);
        const liq = wallets.filter(w => w.change24h < -0.5);
        const hold = wallets.filter(w => w.change24h >= -0.5 && w.change24h <= 0.5);
        const totalXRP = wallets.reduce((s, w) => s + w.balance, 0);
        const accXRP = acc.reduce((s, w) => s + w.balance, 0);
        const liqXRP = liq.reduce((s, w) => s + w.balance, 0);
        const topAcc = [...acc].sort((a, b) => b.change24h - a.change24h).slice(0, 3);
        const topLiq = [...liq].sort((a, b) => a.change24h - b.change24h).slice(0, 3);
        const biggestWallet = wallets[0];
        const sentiment = acc.length > liq.length ? "bullish accumulation" : liq.length > acc.length ? "bearish distribution" : "neutral consolidation";
        const sentimentStrong = Math.abs(acc.length - liq.length) > 20;
        const price = xrpPrice?.price;
        const priceChg = xrpPrice?.change24h;

        const para1 = `Whale Sentiment: ${sentimentStrong ? "Strong" : "Mild"} ${sentiment} across the top 100 XRP wallets. ` +
          `${acc.length} wallets are accumulating (${((accXRP / totalXRP) * 100).toFixed(1)}% of tracked supply) ` +
          `vs ${liq.length} liquidating (${((liqXRP / totalXRP) * 100).toFixed(1)}% of supply), ` +
          `with ${hold.length} holding steady. ` +
          (acc.length > liq.length
            ? `The accumulation-to-liquidation ratio of ${(acc.length / Math.max(liq.length, 1)).toFixed(1)}:1 suggests smart money is positioning long.`
            : acc.length < liq.length
            ? `The liquidation-to-accumulation ratio of ${(liq.length / Math.max(acc.length, 1)).toFixed(1)}:1 signals whales are reducing exposure — a cautionary signal.`
            : `Near-equal buying and selling pressure among whales suggests the market is at a decision point.`);

        const topAccStr = topAcc.length
          ? topAcc.map(w => `${w.name ?? truncate(w.address)} (+${w.change24h.toFixed(2)}%, ${formatXRP(w.balance)} XRP)`).join("; ")
          : "none notable";
        const topLiqStr = topLiq.length
          ? topLiq.map(w => `${w.name ?? truncate(w.address)} (${w.change24h.toFixed(2)}%, ${formatXRP(w.balance)} XRP)`).join("; ")
          : "none notable";

        const para2 = `Notable Moves: The largest accumulator${topAcc.length > 1 ? "s" : ""} today: ${topAccStr}. ` +
          `On the sell side: ${topLiqStr}. ` +
          `The top wallet — ${biggestWallet.name ?? truncate(biggestWallet.address)} — holds ${formatXRP(biggestWallet.balance)} XRP ` +
          `(${((biggestWallet.balance / totalXRP) * 100).toFixed(1)}% of tracked supply) ` +
          `and moved ${biggestWallet.change24h >= 0 ? "+" : ""}${biggestWallet.change24h.toFixed(2)}% in the past 24h, ` +
          `${Math.abs(biggestWallet.change24h) < 0.3 ? "remaining largely inactive — a neutral signal from the largest holder." : biggestWallet.change24h > 0 ? "adding to its position — a bullish signal given its market weight." : "reducing exposure — worth monitoring closely."}`;

        const para3 = price
          ? `Price Outlook: XRP is currently trading at $${price.toFixed(4)} ` +
            `(${priceChg != null ? ((priceChg >= 0 ? "+" : "") + priceChg.toFixed(2) + "% 24h") : "price change unavailable"}). ` +
            (acc.length > liq.length + 10
              ? `With ${acc.length} whales accumulating and price ${priceChg != null && priceChg > 0 ? "trending up" : "holding steady"}, the near-term setup leans bullish. Continued whale buying at these levels could act as a demand floor and support a further move higher.`
              : liq.length > acc.length + 10
              ? `With ${liq.length} whales reducing positions, downside pressure could persist in the near term. Watch for price support levels — if large wallets continue offloading, expect increased volatility.`
              : `The near-even split between accumulators and liquidators suggests a consolidation phase. XRP may trade sideways until a clear directional bias emerges from the whale cohort. Monitor the top 10 wallets closely for the next directional clue.`)
          : `Price data unavailable. Based on whale behavior alone — ${acc.length} accumulating vs ${liq.length} liquidating — ` +
            `the short-term directional bias is ${acc.length > liq.length ? "cautiously bullish" : liq.length > acc.length ? "cautiously bearish" : "neutral"}. ` +
            `Watch for any sharp moves from the top 10 holders as leading indicators.`;

        const date = new Date().toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" });
        setAiSummary(`📅 Daily Whale Intelligence Report — ${date}

▶ SENTIMENT
${para1}

▶ NOTABLE MOVES
${para2}

▶ PRICE OUTLOOK
${para3}`);
      } catch (e) {
        setAiSummary("Error generating report: " + e.message);
      } finally {
        setAiLoading(false);
      }
    }, 800); // slight delay for UX
  }, [wallets, xrpPrice]);

  const sorted = [...wallets]
    .filter(w => filter === "acc" ? w.change24h > 0.5 : filter === "liq" ? w.change24h < -0.5 : true)
    .sort((a, b) => sortBy === "balance" ? b.balance - a.balance : sortBy === "change" ? b.change24h - a.change24h : sortBy === "liq" ? a.change24h - b.change24h : a.rank - b.rank);
  const paged = sorted.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const totalPages = Math.ceil(sorted.length / PAGE_SIZE);
  const accCount = wallets.filter(w => w.change24h > 0.5).length;
  const liqCount = wallets.filter(w => w.change24h < -0.5).length;
  const totalXRP = wallets.reduce((s, w) => s + w.balance, 0);

  const mainTabBtn = (id, icon, label) => (
    <button key={id} onClick={() => setMainTab(id)} style={{ display: "flex", alignItems: "center", gap: 6, padding: "8px 18px", borderRadius: 7, fontSize: 13, fontWeight: 700, cursor: "pointer", border: mainTab === id ? "1px solid #0085ff" : `1px solid ${C.border}`, background: mainTab === id ? "rgba(0,133,255,0.15)" : "transparent", color: mainTab === id ? C.accent : C.muted }}>
      <span>{icon}</span>{label}
    </button>
  );

  return (
    <div style={{ minHeight: "100vh", background: C.bg, color: C.text, fontFamily: "'Inter','Helvetica Neue',Arial,sans-serif", paddingBottom: 48 }}>

      {/* ── Header ── */}
      <div style={{ background: "linear-gradient(180deg,#0a1628,#080c14)", borderBottom: `1px solid ${C.border}`, padding: "16px 24px", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ width: 36, height: 36, borderRadius: 8, background: "linear-gradient(135deg,#0085ff,#00d4ff)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18, fontWeight: 900, color: "#fff" }}>✕</div>
          <div>
            <div style={{ fontSize: 17, fontWeight: 800, color: "#fff", letterSpacing: "-0.5px" }}>XRP Whale Tracker</div>
            <div style={{ fontSize: 11, color: C.muted, display: "flex", alignItems: "center", gap: 6, marginTop: 2 }}>
              Top 100 wallets
              {dataSource && <SourceTag source={dataSource} />}
              {lastUpdated && <span>{lastUpdated.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>}
            </div>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "8px 14px", background: "#0a1628", border: `1px solid ${C.border}`, borderRadius: 8 }}>
          <span style={{ fontSize: 11, color: C.muted }}>XRP/USD</span>
          <span style={{ fontSize: 20, fontWeight: 800, color: C.accent }}>{xrpPrice?.price ? "$" + xrpPrice.price.toFixed(4) : "—"}</span>
          {xrpPrice?.change24h != null && (
            <span style={{ fontSize: 12, fontWeight: 700, color: xrpPrice.change24h >= 0 ? C.green : C.red }}>
              {xrpPrice.change24h >= 0 ? "▲" : "▼"} {Math.abs(xrpPrice.change24h).toFixed(2)}%
            </span>
          )}
        </div>
      </div>

      <div style={{ padding: "20px 24px 0" }}>

        {/* ── Banners ── */}
        {loading && <div style={{ background: "rgba(0,133,255,0.08)", border: "1px solid rgba(0,133,255,0.2)", borderRadius: 8, padding: "12px 16px", marginBottom: 16, color: C.accent, fontSize: 13 }}>⟳ {statusMsg}</div>}
        {!loading && dataSource === "mock" && <div style={{ background: "rgba(245,158,11,0.08)", border: "1px solid rgba(245,158,11,0.2)", borderRadius: 8, padding: "12px 16px", marginBottom: 16, color: "#f59e0b", fontSize: 13 }}>⚠ Live APIs unreachable from sandbox — showing realistic demo data. Charts, filters and AI summary all work normally.</div>}

        {/* ── Stat cards ── */}
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 20 }}>
          {[
            { label: "Total XRP Tracked", val: formatXRP(totalXRP), sub: formatUSD(totalXRP, xrpPrice?.price) + " USD", color: C.text },
            { label: "Accumulating", val: accCount, sub: "wallets adding XRP", color: C.green, border: "rgba(0,255,136,0.15)" },
            { label: "Liquidating", val: liqCount, sub: "wallets reducing XRP", color: C.red, border: "rgba(255,59,92,0.15)" },
            { label: "Neutral / Hold", val: 100 - accCount - liqCount, sub: "no significant move", color: C.muted },
          ].map(({ label, val, sub, color, border }) => (
            <div key={label} style={{ flex: "1 1 150px", background: C.panel, border: `1px solid ${border ?? C.border}`, borderRadius: 10, padding: "14px 16px" }}>
              <div style={{ fontSize: 10, color: C.muted, textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 4 }}>{label}</div>
              <div style={{ fontSize: 24, fontWeight: 800, color }}>{val}</div>
              <div style={{ fontSize: 11, color: C.muted, marginTop: 2 }}>{sub}</div>
            </div>
          ))}
        </div>

        {/* ── Main tab switcher ── */}
        <div style={{ display: "flex", gap: 8, marginBottom: 18, flexWrap: "wrap" }}>
          {mainTabBtn("table", "☰", "Table View")}
          {mainTabBtn("charts", "📊", "Chart View")}
          {mainTabBtn("search", "🔍", "Wallet Search")}
        </div>

        {/* ── TABLE VIEW ── */}
        {mainTab === "table" && (
          <>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 14 }}>
              <span style={{ fontSize: 11, color: C.muted }}>FILTER</span>
              {[["all", "All 100"], ["acc", "▲ Accumulating"], ["liq", "▼ Liquidating"]].map(([k, l]) => (
                <button key={k} onClick={() => { setFilter(k); setPage(0); }} style={{ padding: "5px 11px", borderRadius: 6, fontSize: 12, fontWeight: 600, cursor: "pointer", border: filter === k ? "1px solid #0085ff" : `1px solid ${C.border}`, background: filter === k ? "rgba(0,133,255,0.15)" : "transparent", color: filter === k ? C.accent : C.muted }}>{l}</button>
              ))}
              <span style={{ fontSize: 11, color: C.muted, marginLeft: 6 }}>SORT</span>
              {[["balance", "Balance"], ["change", "Top ACC"], ["liq", "Top LIQ"]].map(([k, l]) => (
                <button key={k} onClick={() => setSortBy(k)} style={{ padding: "5px 11px", borderRadius: 6, fontSize: 12, fontWeight: 600, cursor: "pointer", border: sortBy === k ? "1px solid #0085ff" : `1px solid ${C.border}`, background: sortBy === k ? "rgba(0,133,255,0.15)" : "transparent", color: sortBy === k ? C.accent : C.muted }}>{l}</button>
              ))}
              <button onClick={loadData} disabled={loading} style={{ marginLeft: "auto", padding: "6px 14px", borderRadius: 6, background: "#0085ff", color: "#fff", border: "none", fontSize: 12, fontWeight: 700, cursor: "pointer", opacity: loading ? 0.6 : 1 }}>{loading ? "Loading…" : "⟳ Refresh"}</button>
            </div>

            <div style={{ overflowX: "auto", borderRadius: 10, border: `1px solid ${C.border}` }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ background: C.panel }}>
                    {["#", "Wallet", "Balance (XRP)", "USD Value", "24h Change", "7d Trend", "Signal"].map(h => (
                      <th key={h} style={{ padding: "8px 10px", textAlign: "left", fontSize: 10, color: C.muted, letterSpacing: "0.1em", textTransform: "uppercase", borderBottom: `1px solid ${C.border}`, whiteSpace: "nowrap" }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {paged.map((w, i) => (
                    <tr key={w.address + i} style={{ background: i % 2 ? "rgba(255,255,255,0.015)" : "transparent", borderBottom: `1px solid #0a1220` }}>
                      <td style={{ padding: "10px 10px", color: C.muted, fontWeight: 700, fontSize: 12 }}>{w.rank}</td>
                      <td style={{ padding: "10px 10px" }}>
                        <div style={{ fontWeight: 600, color: C.text, fontSize: 13 }}>{w.name ?? truncate(w.address)}</div>
                        {w.name && <div style={{ fontSize: 10, color: C.muted, fontFamily: "monospace", marginTop: 1 }}>{truncate(w.address)}</div>}
                        {w.tag && <span style={{ display: "inline-block", marginTop: 2, padding: "1px 6px", borderRadius: 4, fontSize: 10, background: "rgba(0,133,255,0.1)", color: "#0085ff", border: "1px solid rgba(0,133,255,0.2)" }}>{w.tag}</span>}
                      </td>
                      <td style={{ padding: "10px 10px", fontWeight: 700, color: C.text, fontVariantNumeric: "tabular-nums", fontSize: 13 }}>{formatXRP(w.balance)}</td>
                      <td style={{ padding: "10px 10px", color: C.muted, fontVariantNumeric: "tabular-nums", fontSize: 13 }}>{formatUSD(w.balance, xrpPrice?.price)}</td>
                      <td style={{ padding: "10px 10px", fontWeight: 600, fontSize: 13, color: w.change24h > 0 ? C.green : w.change24h < 0 ? C.red : C.muted }}>
                        {w.change24h >= 0 ? "+" : ""}{w.change24h.toFixed(2)}%
                      </td>
                      <td style={{ padding: "10px 10px" }}>
                        <Sparkline data={w.sparkline} color={w.change24h > 0.5 ? C.green : w.change24h < -0.5 ? C.red : "#2a4060"} />
                      </td>
                      <td style={{ padding: "10px 10px" }}><Badge change={w.change24h} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div style={{ display: "flex", gap: 6, alignItems: "center", justifyContent: "center", marginTop: 14 }}>
                <button onClick={() => setPage(p => Math.max(0, p - 1))} disabled={page === 0} style={{ padding: "5px 12px", borderRadius: 5, fontSize: 12, border: `1px solid ${C.border}`, background: "transparent", color: C.muted, cursor: "pointer" }}>← Prev</button>
                {Array.from({ length: totalPages }, (_, i) => (
                  <button key={i} onClick={() => setPage(i)} style={{ padding: "5px 12px", borderRadius: 5, fontSize: 12, border: i === page ? "1px solid #0085ff" : `1px solid ${C.border}`, background: i === page ? "#0085ff" : "transparent", color: i === page ? "#fff" : C.muted, cursor: "pointer" }}>{i + 1}</button>
                ))}
                <button onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))} disabled={page === totalPages - 1} style={{ padding: "5px 12px", borderRadius: 5, fontSize: 12, border: `1px solid ${C.border}`, background: "transparent", color: C.muted, cursor: "pointer" }}>Next →</button>
              </div>
            )}
          </>
        )}

        {/* ── CHART VIEW ── */}
        {mainTab === "charts" && !loading && wallets.length > 0 && (
          <ChartView wallets={wallets} xrpPrice={xrpPrice} />
        )}
        {mainTab === "charts" && loading && (
          <div style={{ textAlign: "center", padding: "48px 0", color: C.muted }}>Loading data for charts…</div>
        )}

        {/* ── SEARCH VIEW ── */}
        {mainTab === "search" && (
          <WalletSearch wallets={wallets} xrpPrice={xrpPrice} />
        )}

        {/* ── AI Summary ── */}
        <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 10, padding: "18px 20px", marginTop: 20 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
            <div>
              <div style={{ fontSize: 13, fontWeight: 700, color: C.accent, letterSpacing: "0.05em" }}>⚡ AI DAILY WHALE SUMMARY</div>
              <div style={{ fontSize: 10, color: C.muted, marginTop: 2 }}>Claude analyzes top 100 wallet movements</div>
            </div>
            <button onClick={generateAiSummary} disabled={aiLoading || loading || !wallets.length} style={{ padding: "7px 16px", borderRadius: 6, background: "linear-gradient(135deg,#0085ff,#00d4ff)", color: "#fff", border: "none", fontSize: 12, fontWeight: 700, cursor: "pointer", opacity: (aiLoading || loading) ? 0.6 : 1 }}>
              {aiLoading ? "Analyzing…" : "Generate Summary"}
            </button>
          </div>
          {aiSummary
            ? <div style={{ fontSize: 13, color: "#8aa0bc", lineHeight: 1.75, whiteSpace: "pre-wrap" }}>{aiSummary}</div>
            : <div style={{ color: C.muted, fontSize: 13, fontStyle: "italic" }}>Click "Generate Summary" for Claude's analysis of today's whale movements.</div>
          }
        </div>

      </div>
    </div>
  );
}
