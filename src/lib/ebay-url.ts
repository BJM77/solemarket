export interface EbayQueryProduct {
  title?: string | null;
  year?: string | number | null;
  manufacturer?: string | null;
  brand?: string | null;
  cardNumber?: string | null;
  setName?: string | null;
}

/**
 * Builds a focused eBay Australia Sold & Completed search query for a listing
 * without calling any AI model or external API.
 */
export function buildEbaySoldQuery(product: EbayQueryProduct): string {
  const title = (product.title || '').trim();
  const titleLower = title.toLowerCase();
  const parts: string[] = [];

  const year = product.year != null ? String(product.year).trim() : '';
  if (year && !titleLower.includes(year.toLowerCase())) {
    parts.push(year);
  }

  const brand = (product.manufacturer || product.brand || '').trim();
  if (brand && !titleLower.includes(brand.toLowerCase())) {
    parts.push(brand);
  }

  const setName = (product.setName || '').trim();
  if (setName && !titleLower.includes(setName.toLowerCase())) {
    parts.push(setName);
  }

  if (title) {
    parts.push(title);
  }

  const cardNumber = (product.cardNumber || '').trim();
  if (cardNumber) {
    const cleanNum = cardNumber.replace(/^#/, '');
    if (cleanNum && !titleLower.includes(cleanNum.toLowerCase())) {
      parts.push(`#${cleanNum}`);
    }
  }

  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

export function buildEbaySoldUrl(product: EbayQueryProduct): string {
  const query = buildEbaySoldQuery(product);
  return `https://www.ebay.com.au/sch/i.html?_nkw=${encodeURIComponent(query)}&LH_Sold=1&LH_Complete=1`;
}
