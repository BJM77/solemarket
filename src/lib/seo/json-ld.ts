/**
 * Safely serialize an object to a JSON-LD string for use inside
 * `<script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }} />`.
 *
 * Escapes `<` as `\u003c` so user-controlled strings (such as product or guide
 * titles containing `</script>`) can never break out of the script element.
 */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
