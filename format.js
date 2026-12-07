// Number formatting shared by the mission page and the contract board.

export const usd = value => {
  const amount = Math.abs(value);
  const sign = value < 0 ? "−" : "";
  if (amount >= 999_500) return `${sign}$${Number((amount / 1e6).toFixed(2))}M`;
  if (amount >= 1000) return `${sign}$${Math.round(amount / 1e3)}k`;
  return `${sign}$${Math.round(amount)}`;
};

export const signedUsd = value => value > 0 ? `+${usd(value)}` : usd(value);

export const pct = value => value > 0 && value < 0.001 ? "<0.1%"
  : value < 0.1 ? `${(value * 100).toFixed(1)}%` : `${Math.round(value * 100)}%`;
