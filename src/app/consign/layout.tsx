import { pageAlternates } from '@/lib/seo/alternates';
import type { Metadata } from 'next';

export const metadata: Metadata = {
    alternates: pageAlternates('/consign'),
    title: 'Consignment Services | Sell Your Collectibles Hassle-Free',
    description: 'Consignment for basketball cards, sneakers and collectibles on Benched in Australia. Stay anonymous, and let us handle the listing and sale process.',
    keywords: 'consignment, collectibles consignment Australia, sell basketball cards, sell sneakers, collectibles broker, anonymous selling',
    openGraph: {
        title: 'Professional Consignment Services',
        description: 'Ask about consignment for basketball cards, sneakers and collectibles on Benched in Australia. Stay anonymous and let us handle the listing process.',
        type: 'website',
    },
};

export { default } from './page';
