import { getUpgradePrice } from '../../utils/upgradePricing';
import { ANNUAL_MONTHLY_EQUIVALENT, ANNUAL_PRICE, MONTHLY_PRICE } from '../../config/pricing';

describe('getUpgradePrice', () => {
  test('monthly list price without a sale', () => {
    expect(getUpgradePrice('monthly', null)).toEqual({ price: MONTHLY_PRICE, listPrice: null, monthlyEquivalent: null, product: 'monthly', hasTrial: true });
  });

  test('annual list price with its monthly equivalent', () => {
    expect(getUpgradePrice('annual', { isActive: false })).toEqual({
      price: ANNUAL_PRICE,
      listPrice: null,
      monthlyEquivalent: ANNUAL_MONTHLY_EQUIVALENT,
      product: 'annual',
      hasTrial: true,
    });
  });

  test('active sale shows promo price and the struck list price', () => {
    const sale = { isActive: true, prices: { monthlyPromo: { amount: 9 }, annualPromo: { amount: 90 } } };
    expect(getUpgradePrice('monthly', sale)).toEqual({ price: 9, listPrice: MONTHLY_PRICE, monthlyEquivalent: null, product: 'promo-monthly', hasTrial: false });
    expect(getUpgradePrice('annual', sale)).toEqual({ price: 90, listPrice: ANNUAL_PRICE, monthlyEquivalent: '7.50', product: 'promo-annual', hasTrial: false });
  });

  test('active sale without a promo amount falls back to list price', () => {
    expect(getUpgradePrice('monthly', { isActive: true, prices: {} })).toEqual({
      price: MONTHLY_PRICE,
      listPrice: null,
      monthlyEquivalent: null,
      product: 'monthly',
      hasTrial: true,
    });
  });
});

describe('getUpgradePrice checkout product', () => {
  test('regular plans check out the regular product with a free trial', () => {
    expect(getUpgradePrice('monthly', null)).toEqual(expect.objectContaining({ product: 'monthly', hasTrial: true }));
    expect(getUpgradePrice('annual', { isActive: false })).toEqual(expect.objectContaining({ product: 'annual', hasTrial: true }));
  });

  test('during a sale the promo product is charged and there is no trial', () => {
    const sale = { isActive: true, prices: { monthlyPromo: { amount: 9 }, annualPromo: { amount: 90 } } };
    expect(getUpgradePrice('monthly', sale)).toEqual(expect.objectContaining({ product: 'promo-monthly', hasTrial: false }));
    expect(getUpgradePrice('annual', sale)).toEqual(expect.objectContaining({ product: 'promo-annual', hasTrial: false }));
  });

  test('a sale with no promo for this period keeps the regular product and trial', () => {
    const sale = { isActive: true, prices: { monthlyPromo: { amount: 9 } } };
    expect(getUpgradePrice('annual', sale)).toEqual(expect.objectContaining({ product: 'annual', hasTrial: true }));
  });
});
