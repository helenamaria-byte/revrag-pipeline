export const SEGMENTS = [
  { key: "bank", label: "Banks" },
  { key: "nbfc_lending", label: "NBFC & digital lending" },
  { key: "insurance", label: "Insurance & insurtech" },
  { key: "broking_wealth", label: "Broking, wealth & investing" },
  { key: "amc", label: "Mutual funds & AMCs" },
  { key: "payments", label: "Payments & UPI" },
  { key: "cards_bnpl", label: "Credit cards & BNPL" },
  { key: "neobank", label: "Neobanks" },
  { key: "microfinance", label: "Microfinance" },
  { key: "marketplace", label: "Loan & insurance marketplaces" },
] as const;

export type SegmentKey = (typeof SEGMENTS)[number]["key"];

export function segmentLabel(key: string) {
  return SEGMENTS.find((s) => s.key === key)?.label ?? key;
}

export const DEFAULT_ICP = {
  geography: "India",
  segments: SEGMENTS.map((s) => s.key) as string[],
  mau_bar: 1_000_000,
  rank_boost_top_n: 100,
};
export type Icp = typeof DEFAULT_ICP;

export const PIPELINE_STAGES = [
  "new",
  "qualified",
  "researching",
  "ready_to_contact",
  "contacted",
  "meeting",
  "won",
  "lost",
  "disqualified",
] as const;

export const STEPS = ["apps", "scale", "qualify", "growth", "news", "contacts", "feedback", "score", "draft"] as const;
export type Step = (typeof STEPS)[number];

/** Seed list: real company names only. App IDs are resolved live from the stores, never hardcoded. */
export const SEED_COMPANIES: { name: string; segment: SegmentKey; aliases: string[] }[] = [
  { name: "HDFC Bank", segment: "bank", aliases: ["HDFC Bank"] },
  { name: "State Bank of India", segment: "bank", aliases: ["SBI", "YONO", "State Bank of India"] },
  { name: "ICICI Bank", segment: "bank", aliases: ["ICICI Bank", "iMobile"] },
  { name: "Axis Bank", segment: "bank", aliases: ["Axis Bank", "Axis Mobile"] },
  { name: "Kotak Mahindra Bank", segment: "bank", aliases: ["Kotak Mahindra", "Kotak"] },
  { name: "IDFC FIRST Bank", segment: "bank", aliases: ["IDFC FIRST", "IDFC First Bank"] },
  { name: "Federal Bank", segment: "bank", aliases: ["Federal Bank", "FedMobile"] },
  { name: "AU Small Finance Bank", segment: "bank", aliases: ["AU Small Finance", "AU Bank", "AU 0101"] },
  { name: "Ujjivan Small Finance Bank", segment: "bank", aliases: ["Ujjivan"] },
  { name: "Suryoday Small Finance Bank", segment: "bank", aliases: ["Suryoday"] },
  { name: "Karnataka Bank", segment: "bank", aliases: ["Karnataka Bank", "KBL"] },
  { name: "Bajaj Finserv", segment: "nbfc_lending", aliases: ["Bajaj Finserv", "Bajaj Finance"] },
  { name: "KreditBee", segment: "nbfc_lending", aliases: ["KreditBee", "Krazybee"] },
  { name: "Navi", segment: "nbfc_lending", aliases: ["Navi"] },
  { name: "Moneyview", segment: "nbfc_lending", aliases: ["Moneyview", "Money View", "Whizdm"] },
  { name: "PhonePe", segment: "payments", aliases: ["PhonePe"] },
  { name: "Paytm", segment: "payments", aliases: ["Paytm", "One97"] },
  { name: "CRED", segment: "cards_bnpl", aliases: ["CRED", "Dreamplug"] },
  { name: "Groww", segment: "broking_wealth", aliases: ["Groww", "Billionbrains"] },
  { name: "Zerodha", segment: "broking_wealth", aliases: ["Zerodha", "Kite"] },
  { name: "Angel One", segment: "broking_wealth", aliases: ["Angel One", "Angel Broking"] },
  { name: "Upstox", segment: "broking_wealth", aliases: ["Upstox", "RKSV"] },
  { name: "Nippon India Mutual Fund", segment: "amc", aliases: ["Nippon India", "NAM India", "Nippon Life India Asset Management"] },
  { name: "Policybazaar", segment: "marketplace", aliases: ["Policybazaar", "PB Fintech"] },
  { name: "ACKO", segment: "insurance", aliases: ["ACKO"] },
  { name: "Go Digit General Insurance", segment: "insurance", aliases: ["Go Digit", "Digit Insurance", "Digit"] },
  { name: "Star Health Insurance", segment: "insurance", aliases: ["Star Health"] },
  { name: "HDFC Life", segment: "insurance", aliases: ["HDFC Life"] },
  { name: "LIC", segment: "insurance", aliases: ["Life Insurance Corporation", "LIC"] },
  { name: "Edelweiss Life Insurance", segment: "insurance", aliases: ["Edelweiss Life", "Edelweiss Tokio"] },
  { name: "Jupiter", segment: "neobank", aliases: ["Jupiter", "Amica Financial"] },
  { name: "CreditAccess Grameen", segment: "microfinance", aliases: ["CreditAccess Grameen", "CreditAccess"] },
];
