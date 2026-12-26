export interface Guide {
    slug: string;
    title: string;
    excerpt: string;
    content: string; // HTML or Markdown content
    coverImage: string;
    date: string;
    author: string;
    readingTime: string;
    category: 'Sneakers' | 'Collector Cards' | 'General';
}

export const SEO_GUIDES: Guide[] = [
    {
        slug: 'how-to-authenticate-jordan-1s',
        title: 'How to Authenticate Air Jordan 1s: The Ultimate Guide',
        excerpt: 'Learn the professional methods for spotting fake Air Jordan 1s before you buy.',
        content: `
      <h2>The Importance of Authentication</h2>
      <p>As the sneaker market grows, so does the sophistication of replicas. The Air Jordan 1 is one of the most replicated shoes in the world. Knowing how to spot a fake is crucial for any serious collector in Australia.</p>
      
      <h2>1. The Wing Logo</h2>
      <p>The Wings logo on a genuine Jordan 1 should be deeply embossed, not just printed. The letters "A" and "R" in JORDAN should touch at the bottom. The spacing between the basketball panels should be thin and crisp, not muddy.</p>
      
      <h2>2. The Swoosh and Stitching</h2>
      <p>Pay close attention to the sweeping point of the Nike Swoosh. It should be sharp and elegant. The stitching across the shoe should be uniformly tight and perfectly parallel to the edges. Corner stitching flaws where the stitch line cuts across the Swoosh instead of above it are a common giveaway on older replicas.</p>

      <h2>3. The Hourglass Shape</h2>
      <p>When viewed from directly behind, an authentic Air Jordan 1 will have a distinct "hourglass" shape: wider at the top, curving in at the middle, and widening slightly at the base. Many fakes are completely straight and rigid.</p>

      <h2>Buying with Confidence on Benched</h2>
      <p>On Benched you pay the seller directly by PayID or cash on pickup. For high-value pairs, meet in Perth and inspect them in person before you pay cash, and only ever pay the PayID shown on your Benched order page.</p>
    `,
        coverImage: 'https://images.unsplash.com/photo-1597045566677-8cf032ed6634?q=80&w=2600&auto=format&fit=crop',
        date: '2024-03-15',
        author: 'Benched Editorial Team',
        readingTime: '5 min read',
        category: 'Sneakers'
    },
    {
        slug: 'investing-in-nba-cards',
        title: 'The Beginner\'s Guide to Investing in NBA Cards in Australia',
        excerpt: 'Everything you need to know to start building a high-value basketball card collection.',
        content: `
      <h2>Why Basketball Cards?</h2>
      <p>The sports card market experienced a massive boom in 2020, and NBA cards led the charge. For Australian collectors, accessing premium cards has traditionally been difficult. Benched changes that by providing a local, secure marketplace.</p>
      
      <h2>Rookie Cards (RC)</h2>
      <p>The golden rule of card investing: Rookie Cards rule the market. A player's first licensed NBA card will almost always be their most valuable. Look for the "RC" shield logo on Panini products.</p>
      
      <h2>Understanding Grading (PSA, BGS, SGC)</h2>
      <p>Grading authenticates a card and assigns it a condition score from 1 to 10. A PSA 10 (Gem Mint) card can sell for significantly more than a raw (ungraded) version of the exact same card. When buying high-end modern cards, graded is usually the safest bet.</p>

      <h2>The Prizm Standard</h2>
      <p>In the modern era (2012-present), Panini Prizm is considered the flagship set. A player's "Silver Prizm" rookie card is the benchmark for its value across the hobby.</p>
    `,
        coverImage: 'https://images.unsplash.com/photo-1540198163009-7afda7da2945?q=80&w=2600&auto=format&fit=crop',
        date: '2024-04-02',
        author: 'Alex (Benched Cards Expert)',
        readingTime: '8 min read',
        category: 'Collector Cards'
    },
    {
        slug: 'ebay-vs-facebook-vs-benched-australia',
        title: 'eBay vs Facebook Marketplace vs Benched: True Cost of Selling Cards & Sneakers in Australia (2026)',
        excerpt: 'Compare seller fees, payout speed, PayID safety, and buyer discovery across eBay Australia, Facebook Marketplace, and Benched.',
        content: `
      <h2>Where Should Australian Collectors Sell Basketball Cards &amp; Sneakers?</h2>
      <p>If you sell NBA cards, graded slabs, or basketball shoes in Australia, platform fees and time-wasters quickly eat into your collection value. Below is a direct comparison of what you actually keep on a <strong>$100 AUD</strong> sale across the three main options in Australia.</p>

      <h2>Side-by-Side Comparison (Australia, AUD)</h2>
      <table>
        <thead>
          <tr>
            <th>Feature</th>
            <th>Benched (benched.au)</th>
            <th>eBay Australia</th>
            <th>Facebook Marketplace / Groups</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><strong>Seller Fees</strong></td>
            <td><strong>0% ($0)</strong></td>
            <td>~13.4% + $0.30 (often higher with promoted listings)</td>
            <td>0% (local/PayID)</td>
          </tr>
          <tr>
            <td><strong>You Keep on a $100 Sale</strong></td>
            <td><strong>$100.00 AUD</strong></td>
            <td>~$86.30 AUD (before promoted ad fees)</td>
            <td>$100.00 AUD</td>
          </tr>
          <tr>
            <td><strong>Payment Method</strong></td>
            <td>Direct PayID or Perth cash pickup</td>
            <td>Managed payouts (delayed clearing)</td>
            <td>PayID or cash</td>
          </tr>
          <tr>
            <td><strong>Built for Cards &amp; Sneakers?</strong></td>
            <td>Yes — US shoe size memory, player/set pages, front/back flip, multi-card bundles</td>
            <td>General marketplace</td>
            <td>No — posts get buried in feeds within hours</td>
          </tr>
          <tr>
            <td><strong>Search Engine &amp; AI Visibility</strong></td>
            <td>Indexed on Google &amp; AI search with live AUD prices</td>
            <td>High Google visibility</td>
            <td>Private groups are invisible to Google Search</td>
          </tr>
          <tr>
            <td><strong>Deal &amp; Postage Tracking</strong></td>
            <td>In-chat 4-step Deal Tracker + AusPost / Team Global Express / Sendle links + PayID scam alerts</td>
            <td>Built-in tracking</td>
            <td>Manual chat only</td>
          </tr>
        </tbody>
      </table>

      <h2>Why Paying 13%+ Fees Adds Up Fast</h2>
      <p>Selling 20 cards or 5 pairs of sneakers worth $2,000 AUD total costs roughly <strong>$270+ in eBay fees</strong>. On Benched, listing is free and buyers pay you directly via PayID or cash on pickup in Perth — so you keep every dollar to reinvest in your PC.</p>

      <h2>Best of Both Worlds: Share Your Benched Stack in Facebook Groups</h2>
      <p>You don&apos;t have to abandon Aussie Facebook groups. List your cards once on Benched, claim your clean storefront link (<code>benched.au/u/yourhandle</code>), and use the built-in <strong>Share Collage</strong> tool to generate a priced 2×2 or 3×3 image ready to paste into Facebook or Instagram — sending serious buyers straight to your live listings.</p>
    `,
        coverImage: 'https://images.unsplash.com/photo-1546519638-68e109498ffc?q=80&w=2600&auto=format&fit=crop',
        date: '2026-12-26',
        author: 'Benched Editorial Team',
        readingTime: '4 min read',
        category: 'General'
    }
];

export function getGuideBySlug(slug: string): Guide | undefined {
    return SEO_GUIDES.find(g => g.slug === slug);
}
