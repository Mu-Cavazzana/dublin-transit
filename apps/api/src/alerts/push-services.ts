/**
 * The servers that deliver notifications to the known browsers. The address comes from the visitor,
 * so without this list anyone could make the server send requests to other sites, or to the
 * network that it is on.
 */
const PUSH_SERVICES = [
  // Chrome and the browsers made from it. The second one is for versions that are not stable.
  /^fcm\.googleapis\.com$/,
  /^jmt17\.google\.com$/,
  // Firefox
  /^updates\.push\.services\.mozilla\.com$/,
  // Safari, and the apps on the iPhone's Home Screen
  /\.push\.apple\.com$/,
  // Edge on Windows
  /\.notify\.windows\.com$/,
];

/** Whether a push subscription points to the server of a known browser. */
export function isPushService(endpoint: string): boolean {
  if (!URL.canParse(endpoint)) {
    return false;
  }
  const { protocol, hostname, port } = new URL(endpoint);
  return (
    protocol === 'https:' && port === '' && PUSH_SERVICES.some((service) => service.test(hostname))
  );
}
