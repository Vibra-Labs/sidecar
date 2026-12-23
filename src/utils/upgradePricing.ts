import { ANNUAL_PRICE, MONTHLY_PRICE } from '../config/pricing';

export type BillingPeriod = 'monthly' | 'annual';

/** The parts of the sale config (see services/billingService) this helper reads. */
export interface UpgradeSaleConfig {
  isActive?: boolean;
  prices?: {
    annualPromo?: { amount?: number };
    monthlyPromo?: { amount?: number };
  };
}

export interface UpgradePrice {
  price: number;
  listPrice: number | null;
  monthlyEquivalent: string | null;
  product: string;
  hasTrial: boolean;
}

/**
 * Price to show for a billing period and the product to check out, honoring an active sale.
 * listPrice is set only when a promo replaces it (shown struck through).
 * Sale (promo) products have no free trial; the backend applies the trial to regular products only.
 */
export function getUpgradePrice(
  billingPeriod: BillingPeriod | string,
  saleConfig: UpgradeSaleConfig | null | undefined
): UpgradePrice {
  const isAnnual = billingPeriod === 'annual';
  const regular: number = isAnnual ? ANNUAL_PRICE : MONTHLY_PRICE;
  const promoKey = isAnnual ? 'annualPromo' : 'monthlyPromo';
  const promo = saleConfig?.isActive ? saleConfig.prices?.[promoKey]?.amount : null;
  const price = promo || regular;
  const isPromo = Boolean(promo);

  return {
    price,
    listPrice: price !== regular ? regular : null,
    monthlyEquivalent: isAnnual ? (price / 12).toFixed(2) : null,
    product: isPromo ? `promo-${billingPeriod}` : billingPeriod,
    hasTrial: !isPromo,
  };
}
