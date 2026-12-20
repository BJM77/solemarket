import { brandConfig, SITE_NAME, SITE_URL } from '@/config/brand';
import { buildReturnPolicy } from '@/lib/seo/product-jsonld';
import { serializeJsonLd } from '@/lib/seo/json-ld';

export function StructuredData() {
  const siteUrl = (SITE_URL || 'https://benched.au').replace(/\/$/, '');
  const abs = (u?: string) => (!u ? undefined : /^https?:\/\//.test(u) ? u : `${siteUrl}${u.startsWith('/') ? '' : '/'}${u}`);
  const sameAs = [brandConfig.seo.facebookUrl, brandConfig.seo.instagramUrl, brandConfig.seo.tiktokUrl].filter(Boolean) as string[];
  const phone = brandConfig.contact.phone || undefined;
  
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{
        __html: serializeJsonLd([
          {
            '@context': 'https://schema.org',
            '@type': 'Organization',
            '@id': `${siteUrl}/#organization`,
            name: SITE_NAME,
            description: brandConfig.company.description,
            url: siteUrl,
            logo: {
              '@type': 'ImageObject',
              url: `${siteUrl}${brandConfig.branding.logoUrl}`,
              width: '490',
              height: '200'
            },
            ...(sameAs.length ? { sameAs } : {}),
            areaServed: {
              '@type': 'Country',
              name: brandConfig.contact.address.country
            },
            address: {
              '@type': 'PostalAddress',
              addressLocality: brandConfig.contact.address.city,
              addressRegion: brandConfig.contact.address.state,
              // The postcode default is a placeholder; only publish one that was configured.
              ...(process.env.COMPANY_ADDRESS_POSTCODE && { postalCode: process.env.COMPANY_ADDRESS_POSTCODE }),
              addressCountry: brandConfig.contact.address.country,
              ...(brandConfig.contact.address.street && { streetAddress: brandConfig.contact.address.street })
            },
            hasMerchantReturnPolicy: buildReturnPolicy(siteUrl),
            contactPoint: {
              '@type': 'ContactPoint',
              ...(phone ? { telephone: phone } : {}),
              contactType: 'customer service',
              email: brandConfig.contact.email,
              areaServed: brandConfig.contact.address.country,
              availableLanguage: ['English']
            }
          },
          {
            '@context': 'https://schema.org',
            '@type': 'WebSite',
            '@id': `${siteUrl}/#website`,
            url: siteUrl,
            name: SITE_NAME,
            description: brandConfig.seo.defaultDescription,
            publisher: {
              '@id': `${siteUrl}/#organization`
            },
            potentialAction: {
              '@type': 'SearchAction',
              target: {
                '@type': 'EntryPoint',
                urlTemplate: `${siteUrl}/browse?q={search_term_string}`
              },
              'query-input': 'required name=search_term_string'
            }
          }
        ]),
      }}
    />
  );
}
