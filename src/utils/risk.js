export function classifyHighValueRisk(amountMinor, thresholdMinor, type = 'HIGH_VALUE_TRANSACTION') {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) return null;
  if (!Number.isSafeInteger(thresholdMinor) || thresholdMinor <= 0) return null;
  if (amountMinor < thresholdMinor) return null;
  return { type, severity: 'HIGH', score: 80 };
}